import { existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  createStore,
  DEFINITIONS_GRAPH,
  type SourceSpec,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import {
  type CompilerResult,
  compile,
  executeLocal,
  storeRefusal,
} from "@canonical/ke-graphql";
import { type GraphQLField, isObjectType } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The packs of this repository the command line builds its store from, each
 * with one file of its `definitions/` to find the package by.
 */
const PACKS: Record<string, string> = {
  "@canonical/design-system": "ontology.ttl",
  "@canonical/anatomy-dsl": "ontology.ttl",
  "@canonical/token-ontology": "dt.ttl",
  "@canonical/code-standards": "CodeStandard.ttl",
};

/** Every Turtle file under a directory, sorted. */
const turtleUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .sort()
        .flatMap((entry) => {
          const path = join(dir, entry);
          if (statSync(path).isDirectory()) return turtleUnder(path);
          return path.endsWith(".ttl") ? [path] : [];
        })
    : [];

/**
 * The definitions of every pack, loaded into the definitions graph so the
 * schema reads its classes and properties from them alone, and, unless
 * `data` is false, every pack's data.
 */
const sources = (data = true, extra: string[] = []): SourceSpec[] =>
  Object.entries(PACKS)
    .flatMap(([pack, file]) => {
      const definitions = dirname(
        createRequire(import.meta.url).resolve(`${pack}/definitions/${file}`),
      );
      return [
        ...turtleUnder(definitions).map((path) => ({
          patterns: [path],
          graph: DEFINITIONS_GRAPH,
        })),
        ...(data ? turtleUnder(join(definitions, "..", "data")) : []),
      ];
    })
    .concat(extra.map((content) => ({ content })));

/** Whether a field was made non-null by a requirement. */
const isPromoted = (field: GraphQLField<unknown, unknown>): boolean =>
  (field.extensions as { keGraphql?: { promoted?: boolean } }).keGraphql
    ?.promoted === true;

describe("the packs' graph on a store that enforces its shapes", () => {
  let store: Store;
  let compiled: CompilerResult;

  beforeAll(async () => {
    store = await createStore({ sources: sources(), validation: "enforce" });
    compiled = await compile(store);
  }, 120_000);

  afterAll(() => store.dispose());

  it("conforms and hides no instance, so it is served", async () => {
    expect(await storeRefusal(store, compiled.schema)).toBeUndefined();
  });

  it("answers every promoted field of every instance with a value", async () => {
    let checked = 0;
    for (const type of compiled.mapped.types.values()) {
      const graphqlType = compiled.schema.getType(type.graphqlName);
      if (!isObjectType(graphqlType) || type.embeddable) continue;
      const promoted = Object.values(graphqlType.getFields()).filter(
        isPromoted,
      );
      if (promoted.length === 0) continue;
      const selection = promoted
        .map((field) =>
          /^(String|Int|Float|Boolean)!$/.test(String(field.type))
            ? field.name
            : `${field.name} { __typename }`,
        )
        .join(" ");
      let after: string | null = null;
      do {
        const result = (await executeLocal({
          schema: compiled.schema,
          source: `query ($after: String) { ${type.pluralName}(first: 100, after: $after) {
            edges { node { uri ${selection} } }
            pageInfo { hasNextPage endCursor }
          } }`,
          variableValues: { after },
          contextValue: compiled.createContext(store),
        })) as {
          data?: Record<
            string,
            {
              edges: { node: Record<string, unknown> }[];
              pageInfo: { hasNextPage: boolean; endCursor: string | null };
            }
          >;
          errors?: unknown[];
        };
        expect(result.errors).toBeUndefined();
        const page = result.data?.[type.pluralName];
        for (const { node } of page?.edges ?? []) {
          for (const field of promoted) {
            expect({
              entity: node.uri,
              field: field.name,
              value: node[field.name],
            }).not.toMatchObject({ value: null });
            checked++;
          }
        }
        after = page?.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      } while (after !== null);
    }
    // Not vacuous: the graph has promoted fields with instances.
    expect(checked).toBeGreaterThan(100);
  }, 120_000);

  it.each<ValidationMode>(["enforce", "report"])(
    "prints the same schema from the definitions alone under %s",
    async (validation) => {
      const compileFrom = async (data: boolean) => {
        const each = await createStore({ sources: sources(data), validation });
        try {
          return (await compile(each)).sdl;
        } finally {
          each.dispose();
        }
      };
      const alone = await compileFrom(false);
      expect(alone.length).toBeGreaterThan(0);
      expect(await compileFrom(true)).toBe(alone);
    },
    120_000,
  );

  it.each<ValidationMode>(["enforce", "report"])(
    "prints the same schema whatever definitions a data file states, under %s",
    async (validation) => {
      const compileWith = async (extra: string[]) => {
        const each = await createStore({
          sources: sources(true, extra),
          validation,
        });
        try {
          return (await compile(each)).sdl;
        } finally {
          each.dispose();
        }
      };
      // A data file that declares a class and contradicts a range: the
      // schema reads definitions from the definitions graph only.
      const stray = `@prefix ds: <https://ds.canonical.com/> .
        @prefix owl: <http://www.w3.org/2002/07/owl#> .
        @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        ds:Zz a owl:Class . ds:name rdfs:range xsd:integer .`;
      expect(await compileWith([stray])).toBe(await compileWith([]));
    },
    240_000,
  );

  it("answers node(id:) for every IRI of the store, every promoted field included", async () => {
    const subjects = await store.query(
      "SELECT DISTINCT ?s WHERE { ?s ?p ?o FILTER(isIRI(?s)) }" as never,
    );
    const iris =
      subjects.type === "select"
        ? subjects.termBindings.flatMap((row) => row.s?.value ?? [])
        : [];
    const fragments = [...compiled.mapped.types.values()]
      .flatMap((type) => {
        const graphqlType = compiled.schema.getType(type.graphqlName);
        if (!isObjectType(graphqlType) || type.embeddable) return [];
        const promoted = Object.values(graphqlType.getFields())
          .filter(isPromoted)
          .map((field) => field.name);
        return promoted.length > 0
          ? [`... on ${type.graphqlName} { ${promoted.join(" ")} }`]
          : [];
      })
      .join(" ");
    for (let at = 0; at < iris.length; at += 250) {
      const batch = iris.slice(at, at + 250);
      const result = await executeLocal({
        schema: compiled.schema,
        source: `{ ${batch.map((iri, i) => `n${i}: node(id: ${JSON.stringify(iri)}) { __typename ${fragments} }`).join(" ")} }`,
        contextValue: compiled.createContext(store),
      });
      expect((result as { errors?: unknown[] }).errors).toBeUndefined();
    }
    expect(iris.length).toBeGreaterThan(1000);
  }, 120_000);
});
