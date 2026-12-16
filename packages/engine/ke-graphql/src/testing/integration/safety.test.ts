// =============================================================================
// What a store that enforces its shapes can rely on, case by case: an
// entity served as a type is an instance of it, whatever IRI the client or
// the data names; no cache outlives the validation run it was filled under;
// any execution of the schema is gated, not only executeLocal; the schema
// reads its definitions, texts included, from the definitions graph alone;
// the validator reads the definitions' shapes as they state them; and the
// refusal leaks nothing the report would withhold.
// =============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createStore,
  DEFINITIONS_GRAPH,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import {
  type ExecutionResult,
  type GraphQLSchema,
  GraphQLString,
  graphql,
} from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  CompilationError,
  type CompilerResult,
  compile,
  type SchemaPluginOptions,
} from "../../lib/compiler/index.js";
import createSchemaPlugin from "../../lib/createSchemaPlugin.js";
import { executeLocal } from "../../lib/execution/index.js";
import { storeRefusal } from "../../lib/gate/index.js";
import type { SchemaPluginApi } from "../../lib/index.js";

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .
`;

const ONTOLOGY = `${HEAD}
ex:Thing a owl:Class . ex:Owner a owl:Class . ex:Other a owl:Class .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:oname a owl:DatatypeProperty ; rdfs:domain ex:Owner ; rdfs:range xsd:string ;
  skos:definition "The owner's name." .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Owner .
ex:keeper a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Owner .
ex:owns a owl:ObjectProperty ; rdfs:domain ex:Owner ; rdfs:range ex:Thing ; owl:inverseOf ex:keeper .
ex:either a owl:ObjectProperty ; rdfs:domain ex:Thing ;
  rdfs:range [ owl:unionOf ( ex:Owner ex:Other ) ] ; graphql:singular true .
ex:ThingShape a sh:NodeShape ; sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string ] ;
  sh:property [ sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:nodeKind sh:IRI ; sh:class ex:Owner ] ;
  sh:property [ sh:path ex:keeper ; sh:maxCount 1 ] .
ex:OwnerShape a sh:NodeShape ; sh:targetClass ex:Owner ;
  sh:property [ sh:path ex:oname ; sh:minCount 1 ; sh:datatype xsd:string ] .
`;

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** A store over a file the test rewrites. */
const fileStore = async (
  ttl: string,
  options: {
    validation?: ValidationMode;
    plugin?: SchemaPluginOptions;
    /** Data apart from the definitions (`ttl` goes to the definitions graph). */
    data?: string;
  } = {},
) => {
  const dir = mkdtempSync(join(tmpdir(), "ke-graphql-safety-"));
  const file = join(dir, "graph.ttl");
  const dataFile = join(dir, "data.ttl");
  writeFileSync(file, ttl);
  writeFileSync(dataFile, `${HEAD}\n${options.data ?? ""}`);
  const store = await createStore({
    sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }, dataFile],
    validation: options.validation ?? "enforce",
    plugins: options.plugin ? [createSchemaPlugin(options.plugin)] : [],
  });
  cleanups.push(() => {
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, write: (content: string) => writeFileSync(file, content) };
};

/** The printed type of `Type.field`. */
const typeOf = (schema: GraphQLSchema, type: string, field: string) =>
  String(
    (schema.getType(type) as import("graphql").GraphQLObjectType).getFields()[
      field
    ]?.type,
  );

const run = (
  result: Pick<CompilerResult, "schema" | "createContext">,
  store: Store,
  source: string,
) =>
  executeLocal({
    schema: result.schema,
    source,
    contextValue: result.createContext(store),
  }) as Promise<ExecutionResult>;

describe("an entity served as a type is an instance of it", () => {
  const DATA = `
    ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 ; ex:keeper ex:x ; ex:either ex:x .
    ex:o1 a ex:Owner ; ex:oname "one" .
    ex:x a ex:Thing ; ex:name "x" ; ex:owner ex:o1 .
    ex:o1 ex:owns ex:x, ex:o1 .`;

  it("answers a singular lookup of another class's entity with null", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const result = await compile(store);
    expect(storeRefusal(store)).toBeUndefined();
    const answer = await run(
      result,
      store,
      '{ thing(uri: "http://example.org/o1") { uri name } owner(uri: "http://example.org/o1") { uri } }',
    );
    expect(answer).toEqual({
      data: { thing: null, owner: { uri: "http://example.org/o1" } },
    });
  });

  it("never serves an object field's value as its type when it is another class", async () => {
    const { store } = await fileStore(`${ONTOLOGY}${DATA}`);
    const result = await compile(store);
    const answer = await run(
      result,
      store,
      '{ thing(uri: "http://example.org/t") { keeper { uri oname } either { __typename } } owner(uri: "http://example.org/o1") { owns { edges { node { uri } } } } }',
    );
    expect(answer.errors).toBeUndefined();
    expect(answer.data).toEqual({
      thing: { keeper: null, either: null },
      owner: { owns: { edges: [{ node: { uri: "http://example.org/x" } }] } },
    });
  });

  it("serves a subclass instance in a union as the member it is one of", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:SubOwner a owl:Class ; rdfs:subClassOf ex:Owner .
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 ; ex:either ex:s1 .
      ex:o1 a ex:Owner ; ex:oname "one" .
      ex:s1 a ex:SubOwner ; ex:oname "sub" .`);
    const result = await compile(store);
    const answer = await run(
      result,
      store,
      '{ thing(uri: "http://example.org/t") { either { __typename ... on Owner { oname } } } }',
    );
    expect(answer).toEqual({
      data: { thing: { either: { __typename: "Owner", oname: "sub" } } },
    });
  });

  it("still answers node(id:) with the entity's own type", async () => {
    const { store } = await fileStore(`${ONTOLOGY}${DATA}`);
    const result = await compile(store);
    const answer = await run(
      result,
      store,
      '{ node(id: "http://example.org/o1") { __typename ... on Owner { oname } } }',
    );
    expect(answer).toEqual({
      data: { node: { __typename: "Owner", oname: "one" } },
    });
  });
});

describe("no cache outlives the run it was filled under", () => {
  const FIRST = `${ONTOLOGY}
    ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
    ex:o1 a ex:Owner ; ex:oname "one" .`;
  const SECOND = `${ONTOLOGY}
    ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o2 .
    ex:o2 a ex:Owner ; ex:oname "two" .`;
  const LOOKUP =
    '{ thing(uri: "http://example.org/t") { uri owner { uri oname } } }';

  it("serves the new graph from the plugin's result with process caches after a clean reload", async () => {
    const { store, write } = await fileStore(FIRST, {
      plugin: { loaderCache: "process" },
    });
    const result = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
    expect((await run(result, store, LOOKUP)).errors).toBeUndefined();
    write(SECOND);
    await store.reload({ force: true });
    expect(await run(result, store, LOOKUP)).toEqual({
      data: {
        thing: {
          uri: "http://example.org/t",
          owner: { uri: "http://example.org/o2", oname: "two" },
        },
      },
    });
  });

  it("serves the new graph from a result compiled before a reload, with process caches", async () => {
    const { store, write } = await fileStore(FIRST);
    const result = await compile(store, { loaderCache: "process" });
    expect((await run(result, store, LOOKUP)).errors).toBeUndefined();
    write(SECOND);
    await store.reload({ force: true });
    // The caches filled under the first run are not used under the second.
    expect((await run(result, store, LOOKUP)).data).toMatchObject({
      thing: { owner: { oname: "two" } },
    });
  });

  it("serves one schema to two stores, each from its own run", async () => {
    const a = await fileStore(FIRST);
    const b = await fileStore(FIRST);
    const result = await compile(a.store);
    for (const { store } of [a, b, a, b]) {
      expect((await run(result, store, LOOKUP)).errors).toBeUndefined();
    }
  });

  it("refuses a context made before a reload and used after it", async () => {
    const { store, write } = await fileStore(FIRST, {
      plugin: { loaderCache: "process" },
    });
    const result = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
    const context = result.createContext(store);
    write(SECOND);
    await store.reload({ force: true });
    const answer = (await executeLocal({
      schema: result.schema,
      source: LOOKUP,
      contextValue: context,
    })) as ExecutionResult;
    expect(answer.errors?.[0]?.extensions).toMatchObject({
      code: "STORE_NOT_CONFORMING",
      reason: "reloaded",
    });
  });
});

describe("any execution of the schema is gated", () => {
  it("refuses through graphql() itself, and still answers the report", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const result = await compile(store);
    const answer = await graphql({
      schema: result.schema,
      source: "{ things { edges { node { uri name } } } }",
      contextValue: result.createContext(store),
    });
    expect(answer.errors?.length).toBeGreaterThan(0);
    for (const error of answer.errors ?? []) {
      expect(error.extensions?.code).toBe("STORE_NOT_CONFORMING");
    }
    const report = await graphql({
      schema: result.schema,
      source:
        "{ validation { violationFree results { edges { node { focus { uri } } } } } }",
      contextValue: result.createContext(store),
    });
    expect(report.errors).toBeUndefined();
    expect(report.data).toMatchObject({
      validation: {
        violationFree: false,
        results: {
          edges: [{ node: { focus: { uri: "http://example.org/t" } } }],
        },
      },
    });
  });

  it("guards a root field an extension adds without a resolver", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const result = await compile(store, {
      extensions: { Query: { ping: { type: GraphQLString } } },
    });
    const answer = await graphql({
      schema: result.schema,
      source: "{ ping }",
      contextValue: result.createContext(store),
    });
    expect(answer.errors?.[0]?.extensions?.code).toBe("STORE_NOT_CONFORMING");
    const healthy = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const served = await compile(healthy.store, {
      extensions: { Query: { ping: { type: GraphQLString } } },
    });
    expect(
      await graphql({
        schema: served.schema,
        source: "{ ping }",
        contextValue: served.createContext(healthy.store),
      }),
    ).toEqual({ data: { ping: null } });
    expect(storeRefusal(healthy.store)).toBeUndefined();
  });

  it("validates the document before it runs it", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const result = await compile(store);
    const answer = await run(result, store, "{ nothingHere }");
    expect(answer.data).toBeUndefined();
    expect(answer.errors?.[0]?.message).toContain("nothingHere");
  });
});

describe("the schema reads class and property texts from the definitions", () => {
  const DATA = `${HEAD}
    ex:oname skos:definition "Said by the data." ; rdfs:label "data label" .
    ex:Owner skos:definition "A class the data redescribes." .
    ex:o1 a ex:Owner ; ex:oname "one" .`;

  it.each<ValidationMode>(["enforce", "report"])(
    "prints the same SDL with and without the data under %s",
    async (validation) => {
      const compileFrom = async (withData: boolean) => {
        const store = await createStore({
          sources: [
            { content: ONTOLOGY, graph: DEFINITIONS_GRAPH },
            ...(withData ? [{ content: DATA }] : []),
          ],
          validation,
        });
        try {
          return (await compile(store)).sdl;
        } finally {
          store.dispose();
        }
      };
      const alone = await compileFrom(false);
      expect(alone).toContain("The owner's name.");
      expect(await compileFrom(true)).toBe(alone);
    },
  );

  it("reads a class's labels from the definitions alone", async () => {
    const store = await createStore({
      sources: [
        {
          content: `${ONTOLOGY}\nex:Owner rdfs:label "Owner"@en .`,
          graph: DEFINITIONS_GRAPH,
        },
        { content: `${HEAD}\nex:Owner rdfs:label "Data label"@en .` },
      ],
    });
    cleanups.push(() => store.dispose());
    const result = await compile(store);
    const answer = await graphql({
      schema: result.schema,
      source: '{ ontologyClass(uri: "http://example.org/Owner") { label } }',
      contextValue: result.createContext(store),
    });
    expect(answer).toEqual({ data: { ontologyClass: { label: "Owner" } } });
  });
});

describe("data never changes the schema of a store with a definitions graph", () => {
  // Data triples in the definitions vocabulary, drawn at random: a class
  // declaration, a range that contradicts the ontology, a subclass link,
  // a domain, a shape, a graphql: annotation.
  const STRAYS = [
    "ex:Zz a owl:Class .",
    "ex:name rdfs:range xsd:integer .",
    "ex:Owner rdfs:subClassOf ex:Thing .",
    "ex:oname rdfs:domain ex:Thing .",
    "ex:Extra a sh:NodeShape ; sh:targetClass ex:Owner ; sh:property [ sh:path ex:oname ; sh:maxCount 0 ] .",
    "ex:Thing graphql:abstract true .",
    "ex:fresh a owl:DatatypeProperty ; rdfs:domain ex:Thing .",
  ];
  const DATA = `${HEAD}
    ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
    ex:o1 a ex:Owner ; ex:oname "one" .`;

  it.each<ValidationMode>(["enforce", "report"])(
    "prints the same SDL whatever definitions the data states, under %s",
    async (validation) => {
      const compileWith = async (strays: string[]) => {
        const store = await createStore({
          sources: [
            { content: ONTOLOGY, graph: DEFINITIONS_GRAPH },
            { content: `${DATA}\n${strays.join("\n")}` },
          ],
          validation,
        });
        try {
          return await compile(store);
        } finally {
          store.dispose();
        }
      };
      const clean = await compileWith([]);
      let seed = 7;
      for (let round = 0; round < 6; round++) {
        const strays = STRAYS.filter(() => {
          seed = (seed * 1103515245 + 12345) % 2147483648;
          return seed % 2 === 0;
        });
        const dirty = await compileWith(strays.length > 0 ? strays : STRAYS);
        expect(dirty.sdl).toBe(clean.sdl);
      }
      const all = await compileWith(STRAYS);
      expect(all.sdl).toBe(clean.sdl);
      expect(
        all.diagnostics
          .filter((d) => d.code === "V021")
          .map((d) => d.source)
          .sort(),
      ).toEqual(
        [
          "http://example.org/Extra",
          "http://example.org/Owner",
          "http://example.org/Thing",
          "http://example.org/Zz",
          "http://example.org/fresh",
          "http://example.org/name",
          "http://example.org/oname",
          undefined,
        ].sort(),
      );
    },
  );
});

describe("one reading of the definitions' shapes, for the schema and the validator", () => {
  const DEFS = `${HEAD}
    ex:Thing a owl:Class .
    ex:name a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
    ex:S a sh:NodeShape ; sh:targetClass ex:Thing ; sh:property ex:NameShape .
    ex:NameShape sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string .`;
  const OVERRIDES = [
    "ex:S sh:deactivated true .",
    "ex:NameShape sh:deactivated true .",
    "ex:NameShape sh:severity sh:Warning .",
    "ex:NameShape sh:condition ex:Never . ex:Never sh:hasValue ex:nothing .",
    'ex:NameShape sh:defaultValue "d" .',
    'ex:NameShape sh:values "v" .',
    "[] rdf:reifies <<( ex:NameShape sh:minCount 1 )>> ; sh:deactivated true .",
  ];

  it.each(OVERRIDES)(
    "refuses the store when the data says %s",
    async (override) => {
      const { store } = await fileStore(DEFS, {
        data: `@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .\nex:t a ex:Thing .\n${override}`,
      });
      const result = await compile(store);
      expect(typeOf(result.schema, "Thing", "name")).toBe("String");
      const answer = await graphql({
        schema: result.schema,
        source: "{ things { edges { node { name } } } }",
        contextValue: result.createContext(store),
      });
      expect(answer.errors?.[0]?.extensions?.code).toBe("STORE_NOT_CONFORMING");
      expect(answer.errors?.[0]?.extensions?.reason).toBe("violations");
    },
  );
});

describe("the refusal leaks nothing the report would withhold", () => {
  const BROKEN = `${ONTOLOGY}
    ex:t a ex:Thing ; ex:name "secret-value-t" ; ex:owner ex:o1 .
    ex:o1 a ex:Owner .`;

  it.each<[string, SchemaPluginOptions, boolean]>([
    ["by default", {}, true],
    ["with validationReport: false", { validationReport: false }, false],
    ["under mode explicit", { mode: "explicit" }, false],
  ])(
    "states a generic message, with details %s only where the report shows them",
    async (_, options, exposed) => {
      const { store } = await fileStore(
        options.mode === "explicit"
          ? `${BROKEN}\nex:Thing graphql:expose true . ex:Owner graphql:expose true .`
          : BROKEN,
      );
      const result = await compile(store, options);
      const answer = await run(
        result,
        store,
        "{ things { edges { node { uri } } } }",
      );
      const [error] = answer.errors ?? [];
      expect(error?.message).toBe(
        "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
      );
      expect(error?.message).not.toContain("o1");
      if (exposed) {
        expect(error?.extensions?.first).toMatchObject({
          focus: "http://example.org/o1",
        });
      } else {
        expect(error?.extensions?.first).toBeUndefined();
        expect(JSON.stringify(error?.extensions)).not.toContain("o1");
      }
    },
  );
});

describe("the refusal's details", () => {
  it("names no IRI for a violation on a blank node", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 ; ex:keeper [ a ex:Owner ] .
      ex:o1 a ex:Owner ; ex:oname "one" .`);
    const refusal = storeRefusal(store);
    expect(refusal?.details?.first).toMatchObject({ focus: null });
  });
});

describe("a shape the store cannot run", () => {
  it("refuses the compile and the enforcing store, naming the shape and the path", async () => {
    const { store } = await fileStore(`${ONTOLOGY}
      ex:t a ex:Thing ; ex:name "t" ; ex:owner ex:o1 .
      ex:o1 a ex:Owner ; ex:oname "one" .
      ex:Bad a sh:NodeShape ; sh:targetClass ex:Thing ;
        sh:property [ sh:path ex:name ; sh:pattern "([" ] .`);
    const failure = (await compile(store).catch((e: unknown) => e)) as
      | CompilationError
      | undefined;
    expect(failure).toBeInstanceOf(CompilationError);
    expect(failure?.message).toContain(
      'the property shape on <http://example.org/name> of <http://example.org/Bad> has an sh:pattern "(["',
    );
    expect(storeRefusal(store)).toMatchObject({ reason: "failed" });
  });
});
