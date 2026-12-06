import { existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import {
  type CompilerResult,
  compile,
  executeLocal,
  storeRefusal,
} from "@canonical/ke-graphql";
import { type GraphQLField, isObjectType, parse, print, visit } from "graphql";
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

/** The definitions and the data of every pack. */
const sources = (): string[] =>
  Object.entries(PACKS).flatMap(([pack, file]) => {
    const definitions = dirname(
      createRequire(import.meta.url).resolve(`${pack}/definitions/${file}`),
    );
    return [
      ...turtleUnder(definitions),
      ...turtleUnder(join(definitions, "..", "data")),
    ];
  });

/**
 * An SDL with its descriptions left out. `cs:code` is both a property of
 * the code-standards ontology and a category in its data, so the data adds
 * a definition to the property: a description, never a type, comes from
 * the data there.
 */
const withoutDescriptions = (sdl: string): string =>
  print(
    visit(parse(sdl), {
      enter: (node) =>
        "description" in node && node.description
          ? { ...node, description: undefined }
          : undefined,
    }),
  );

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

  it("conforms, so it is served", () => {
    expect(storeRefusal(store)).toBeUndefined();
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

  it("prints the same schema from the definitions alone", async () => {
    const definitionsOnly = await createStore({
      sources: sources().filter((path) => !/[\\/]data[\\/]/.test(path)),
      validation: "enforce",
    });
    try {
      const alone = (await compile(definitionsOnly)).sdl;
      expect(alone.split("\n\n")[0]).toBe(compiled.sdl.split("\n\n")[0]);
      expect(withoutDescriptions(alone)).toBe(
        withoutDescriptions(compiled.sdl),
      );
    } finally {
      definitionsOnly.dispose();
    }
  }, 120_000);
});
