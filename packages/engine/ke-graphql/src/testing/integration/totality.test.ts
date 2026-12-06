// =============================================================================
// Totality, as a property: over generated graphs and shapes, whenever a store
// that enforces its shapes can be served, no answer carries an error, on any
// root field and any way of reaching an entity: listings, singular lookups
// and node(id:) for every IRI of the store (wrong-type and untyped ones
// included), object, list, inverse, union, interface and embedded fields,
// and the report's focus; and again after a reload into another graph with
// process-lifetime caches. Every store that is refused is counted, so both
// sides of the property are seen.
// =============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore, DEFINITIONS_GRAPH, type Store } from "@canonical/ke";
import {
  type GraphQLField,
  type GraphQLNamedType,
  type GraphQLSchema,
  getNamedType,
  graphql,
  isInterfaceType,
  isLeafType,
  isListType,
  isNonNullType,
  isObjectType,
  isUnionType,
} from "graphql";
import { describe, expect, it } from "vitest";
import {
  CompilationError,
  type CompilerResult,
  compile,
} from "../../lib/compiler/index.js";
import createSchemaPlugin from "../../lib/createSchemaPlugin.js";
import { refusalFor } from "../../lib/gate/index.js";
import type { SchemaPluginApi } from "../../lib/index.js";

/** A small seeded generator (mulberry32), so every run sees the same cases. */
const createRandom = (seed: number) => {
  let state = seed;
  return <T>(choices: readonly T[]): T => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return choices[Math.floor(unit * choices.length)] as T;
  };
};

type Pick = ReturnType<typeof createRandom>;

const DEFINITIONS = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .

ex:Doc a owl:Class .
ex:Ref a owl:Class .
ex:SubRef a owl:Class ; rdfs:subClassOf ex:Ref .
ex:Other a owl:Class .
ex:Base a owl:Class ; graphql:abstract true .
ex:Left a owl:Class ; rdfs:subClassOf ex:Base .
ex:Part a owl:Class ; graphql:embeddable true .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:integer .
ex:ratio a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:double .
ex:flag a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:boolean .
ex:rname a owl:DatatypeProperty ; rdfs:domain ex:Ref ; rdfs:range xsd:string .
ex:bname a owl:DatatypeProperty ; rdfs:domain ex:Base ; rdfs:range xsd:string .
ex:size a owl:DatatypeProperty ; rdfs:domain ex:Part ; rdfs:range xsd:string .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Ref ; graphql:singular true .
ex:refs a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Ref .
ex:keeper a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Ref ; graphql:singular true .
ex:kept a owl:ObjectProperty ; rdfs:domain ex:Ref ; rdfs:range ex:Doc ; owl:inverseOf ex:keeper .
ex:either a owl:ObjectProperty ; rdfs:domain ex:Doc ;
  rdfs:range [ owl:unionOf ( ex:Ref ex:Other ) ] ; graphql:singular true .
ex:base a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Base ; graphql:singular true .
ex:part a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Part ; graphql:singular true .
`;

/** The datatypes a shape may state on each property without contradicting its range. */
const DATATYPES: Record<string, readonly string[]> = {
  title: [
    "",
    "sh:datatype xsd:string ;",
    "sh:datatype xsd:int ;",
    "sh:datatype xsd:boolean ;",
    "sh:datatype rdf:langString ;",
  ],
  count: [
    "",
    "sh:datatype xsd:int ;",
    "sh:datatype xsd:integer ;",
    "sh:datatype xsd:long ;",
  ],
  ratio: ["", "sh:datatype xsd:double ;"],
  flag: ["", "sh:datatype xsd:boolean ;"],
};

/** A value that meets each datatype, so that some generated stores conform. */
const FITTING: Record<string, string> = {
  "": '"text"',
  "sh:datatype xsd:string ;": '"text"',
  "sh:datatype xsd:int ;": "7",
  "sh:datatype xsd:integer ;": "7",
  "sh:datatype xsd:long ;": "7",
  "sh:datatype xsd:double ;": '"1.5"^^xsd:double',
  "sh:datatype xsd:boolean ;": "true",
  "sh:datatype rdf:langString ;": '"text"@en',
};

const EXTRAS = ["", "", "sh:severity sh:Warning ;", 'sh:defaultValue "d" ;'];

const LITERALS = [
  "",
  '"text"',
  '"text"@en',
  "7",
  '"2147483648"^^xsd:integer',
  '"INF"^^xsd:double',
  "true",
  "ex:r1",
];

/** Object values: right, subclass, wrong-type, untyped, blank and literal. */
const OBJECTS = ["", "ex:r1", "ex:s1", "ex:o1", "ex:d1", "ex:untyped", '"r1"'];

const OBJECT_PINS = [
  "",
  "sh:class ex:Ref ; sh:nodeKind sh:IRI ;",
  "sh:class ex:Ref ; sh:nodeKind sh:IRI ;",
  "sh:class ex:SubRef ; sh:nodeKind sh:IRI ;",
  "sh:nodeKind sh:IRI ;",
];

/**
 * The data and the shapes of one generated store, over DEFINITIONS. Half
 * the stores are drawn to meet their shapes, with every value a shape does
 * not constrain still drawn from everything (wrong-type, untyped and blank
 * values included), so that served stores carry the values a resolver must
 * not serve under the wrong type; the other half are drawn freely.
 */
const generate = (pick: Pick): { shapes: string; data: string } => {
  const fit = pick([true, false]);
  const shapes: string[] = [];
  const named: string[] = [];
  const values: Record<string, () => string> = {};
  for (const name of ["title", "count", "ratio", "flag"]) {
    const datatype = pick(DATATYPES[name] as readonly string[]);
    const extra = pick(EXTRAS);
    shapes.push(`sh:property ex:P_${name}`);
    named.push(
      `ex:P_${name} sh:path ex:${name} ; sh:minCount ${pick([0, 1, 1])} ; ${datatype} ${extra} .`,
    );
    const constrained = datatype !== "" && extra === "";
    values[name] = () =>
      fit && constrained
        ? (FITTING[datatype] as string)
        : fit
          ? (FITTING[datatype] as string)
          : pick(LITERALS);
  }
  for (const name of ["owner", "keeper", "either"]) {
    const pin = pick(OBJECT_PINS);
    const extra = pick(EXTRAS);
    shapes.push(`sh:property ex:P_${name}`);
    named.push(
      `ex:P_${name} sh:path ex:${name} ; sh:minCount ${pick([0, 1, 1])} ; ${pin} ${extra} .`,
    );
    const constrained = pin !== "" && extra === "";
    values[name] = () =>
      fit && constrained
        ? pin.includes("SubRef")
          ? "ex:s1"
          : pin.includes("sh:class")
            ? pick(["ex:r1", "ex:s1"])
            : pick(["ex:r1", "ex:s1", "ex:o1", "ex:d1", "ex:untyped"])
        : fit
          ? pick(OBJECTS.filter((o) => o !== "" && o !== '"r1"'))
          : pick(OBJECTS);
  }
  shapes.push(
    `sh:property [ sh:path ex:base ; sh:minCount ${pick([0, 1])} ; sh:class ex:Left ; sh:nodeKind sh:IRI ]`,
    `sh:property [ sh:path ex:part ; sh:minCount ${pick([0, 1])} ; sh:nodeKind sh:BlankNode ]`,
  );
  values.refs = () =>
    pick(["ex:r1, ex:s1", "ex:r1, ex:o1, ex:d1", "", "ex:untyped"]);
  values.base = () => (fit ? "ex:l1" : pick(["ex:l1", "ex:r1", ""]));
  values.part = () =>
    fit
      ? pick(['[ ex:size "s" ]', '[ a ex:Part ; ex:size "s" ]'])
      : pick(['[ ex:size "s" ]', "[ a ex:Part ]", ""]);
  const docs = [1, 2].map((n) => {
    const facts = Object.entries(values)
      .map(([name, value]) => [name, value()])
      .filter(([, value]) => value !== "")
      .map(([name, value]) => `ex:${name} ${value}`);
    return `ex:d${n} a ex:Doc${facts.length > 0 ? ` ; ${facts.join(" ; ")}` : ""} .`;
  });
  return {
    shapes: `
ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  ${shapes.join(" ;\n  ")} .
${named.join("\n")}
ex:RefShape a sh:NodeShape ; sh:targetClass ex:Ref ;
  sh:property [ sh:path ex:rname ; sh:minCount ${pick([0, 1])} ; sh:datatype xsd:string ] .
ex:BaseShape a sh:NodeShape ; sh:targetClass ex:Base ;
  sh:property [ sh:path ex:bname ; sh:minCount ${pick([0, 1])} ; sh:datatype xsd:string ] .
ex:PartShape a sh:NodeShape ; sh:targetClass ex:Part ;
  sh:property [ sh:path ex:size ; sh:minCount 1 ; sh:datatype xsd:string ] .`,
    data: `
ex:r1 a ex:Ref ; ex:rname "one" .
ex:s1 a ex:SubRef ; ex:rname "sub" .
ex:o1 a ex:Other .
ex:l1 a ex:Left ; ex:bname ${fit ? '"left"' : pick(['"left"', "7"])} .
${fit ? "" : pick(["", "ex:x1 a ex:Base .", '[] a ex:Ref ; ex:rname "blank" .'])}
${docs.join("\n")}`,
  };
};

/** The prefixes of DEFINITIONS, for a data file of its own. */
const PREFIXES = DEFINITIONS.slice(0, DEFINITIONS.indexOf("ex:Doc a"));

/**
 * What the data may say about a shape of the definitions, to alter what
 * the validator enforces: each must be ignored by the validator exactly as
 * by the compiler, or a served store would answer a promoted field null.
 */
const OVERRIDES = [
  (p: string) => `${p} sh:deactivated true .`,
  () => "ex:DocShape sh:deactivated true .",
  (p: string) => `${p} sh:severity sh:Warning .`,
  (p: string) =>
    `${p} sh:condition ex:Never . ex:Never sh:hasValue ex:nothing .`,
  (p: string) => `${p} sh:defaultValue "d" .`,
  (p: string) => `${p} sh:values "v" .`,
  (p: string) =>
    `[] rdf:reifies <<( ${p} sh:minCount 1 )>> ; sh:deactivated true .`,
  (p: string) => `${p} sh:minCount 0 ; sh:maxCount 0 .`,
  (p: string) => `${p} sh:path ex:elsewhere .`,
  () => "ex:DocShape sh:property [ sh:path ex:flag ; sh:maxCount 0 ] .",
];
const PROPERTY_SHAPES = [
  "title",
  "count",
  "ratio",
  "flag",
  "owner",
  "keeper",
  "either",
].map((name) => `ex:P_${name}`);

/** Whether a field was made non-null by a requirement. */
const isPromoted = (field: GraphQLField<unknown, unknown>): boolean =>
  (field.extensions as { keGraphql?: { promoted?: boolean } }).keGraphql
    ?.promoted === true;

/**
 * A selection on a type, `depth` levels deep: every promoted scalar, and
 * every object field (promoted or not) with its own selection, so that an
 * entity of the wrong class reached through a nullable field would show as
 * an error on a promoted field below it.
 */
const selection = (
  schema: GraphQLSchema,
  type: GraphQLNamedType,
  depth: number,
): string => {
  if (isUnionType(type) || isInterfaceType(type)) {
    const members = schema.getPossibleTypes(type);
    return `__typename ${members.map((m) => `... on ${m.name} { ${selection(schema, m, depth)} }`).join(" ")}`;
  }
  if (!isObjectType(type)) {
    return "";
  }
  const parts = ["__typename"];
  for (const field of Object.values(type.getFields())) {
    const target = getNamedType(field.type);
    if (
      field.name === "_meta" ||
      field.args.some((a) => isNonNullType(a.type))
    ) {
      continue;
    }
    if (isLeafType(target)) {
      if (isPromoted(field) || field.name === "uri") parts.push(field.name);
      continue;
    }
    if (depth === 0) continue;
    parts.push(
      target.name.endsWith("Connection")
        ? `${field.name} { edges { node { ${selection(schema, edgeNode(target), depth - 1)} } } }`
        : `${field.name} { ${selection(schema, target, depth - 1)} }`,
    );
  }
  return parts.join(" ");
};

/** The node type a connection's edges carry. */
const edgeNode = (connection: GraphQLNamedType): GraphQLNamedType => {
  const edge = getNamedType(
    (
      connection as never as {
        getFields: () => Record<string, { type: never }>;
      }
    ).getFields().edges?.type as never,
  );
  return getNamedType(
    (
      edge as never as { getFields: () => Record<string, { type: never }> }
    ).getFields().node?.type as never,
  );
};

/**
 * Every operation that reaches entities: each listing, each singular lookup
 * and node(id:) for every IRI of the store, and the report's focus.
 */
const operations = async (
  schema: GraphQLSchema,
  store: Store,
): Promise<string[]> => {
  const subjects = await store.query(
    "SELECT DISTINCT ?s WHERE { ?s ?p ?o FILTER(isIRI(?s)) }" as never,
  );
  const iris =
    subjects.type === "select"
      ? subjects.termBindings.flatMap((row) => row.s?.value ?? [])
      : [];
  const query = schema.getQueryType();
  const ops: string[] = [];
  for (const field of Object.values(query?.getFields() ?? {})) {
    const target = getNamedType(field.type);
    const argNames = field.args.map((a) => a.name);
    if (field.name === "validation") {
      ops.push(
        `{ validation { results { edges { node { focus { ${selection(schema, schema.getType("Node") as GraphQLNamedType, 2)} } } } } } }`,
      );
    } else if (
      target.name.endsWith("Connection") &&
      !argNames.some((a) => !["first", "after", "last", "before"].includes(a))
    ) {
      ops.push(
        `{ ${field.name}(first: 100) { edges { node { ${selection(schema, edgeNode(target), 2)} } } } }`,
      );
    } else if (argNames.includes("uri") || argNames.includes("id")) {
      const arg = argNames.includes("uri") ? "uri" : "id";
      ops.push(
        `{ ${iris.map((iri, i) => `a${i}: ${field.name}(${arg}: ${JSON.stringify(iri)}) { ${selection(schema, target, 2)} }`).join(" ")} }`,
      );
    } else if (field.args.length === 0 && !isListType(field.type)) {
      ops.push(`{ ${field.name} { __typename } }`);
    }
  }
  return ops.filter((op) => !op.includes("{  }"));
};

/** The errors every operation answers, through graphql() itself. */
const errorsOf = async (
  result: Pick<CompilerResult, "schema" | "createContext">,
  store: Store,
): Promise<unknown[]> => {
  const errors: unknown[] = [];
  for (const source of await operations(result.schema, store)) {
    const answer = await graphql({
      schema: result.schema,
      source,
      contextValue: result.createContext(store),
    });
    errors.push(
      ...(answer.errors ?? []).map((e) => ({ source, error: e.message })),
    );
  }
  return errors;
};

/** Whether the gate serves a store to a fresh context of a result. */
const served = async (
  result: Pick<CompilerResult, "schema" | "createContext">,
  store: Store,
): Promise<boolean> =>
  (await refusalFor(store, result.schema, result.createContext(store))) ===
  undefined;

describe("totality of promoted fields", () => {
  it("answers every root field and every way to an entity without an error whenever a store is served", async () => {
    const pick = createRandom(20261206);
    const dir = mkdtempSync(join(tmpdir(), "ke-graphql-totality-"));
    const file = join(dir, "definitions.ttl");
    const dataFile = join(dir, "data.ttl");
    const counts = { served: 0, refused: 0, reloadedServed: 0, overridden: 0 };
    try {
      for (let round = 0; round < 120; round++) {
        const { shapes, data } = generate(pick);
        writeFileSync(file, `${DEFINITIONS}\n${shapes}`);
        // Half the stores carry a data-side override of a definitions shape.
        const override = pick([true, false])
          ? pick(OVERRIDES)(pick(PROPERTY_SHAPES))
          : "";
        if (override) counts.overridden++;
        const graph = `${PREFIXES}\n${data}\n${override}`;
        writeFileSync(dataFile, graph);
        const store = await createStore({
          sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }, dataFile],
          validation: "enforce",
          plugins: [createSchemaPlugin({ loaderCache: "process" })],
        }).catch((error: unknown) => {
          // A shape that contradicts the ontology refuses the compile.
          if (error instanceof CompilationError) return undefined;
          throw error;
        });
        if (store === undefined) continue;
        try {
          const first = store.api<SchemaPluginApi>(
            "ke-graphql",
          ) as SchemaPluginApi;
          if (!(await served(first, store))) {
            counts.refused++;
            continue;
          }
          counts.served++;
          expect(await errorsOf(first, store)).toEqual([]);
          // Reload into the same graph with one object gone and a value
          // changed, keeping the caches the first round filled: through the
          // first result and through the plugin's new one, a served answer
          // holds no error.
          writeFileSync(
            dataFile,
            graph
              .replace('ex:s1 a ex:SubRef ; ex:rname "sub" .', "")
              .replace('ex:rname "one"', 'ex:rname "changed"'),
          );
          await store.reload({ force: true });
          const next = store.api<SchemaPluginApi>(
            "ke-graphql",
          ) as SchemaPluginApi;
          for (const result of [first, next]) {
            if (await served(result, store)) {
              counts.reloadedServed++;
              expect(await errorsOf(result, store)).toEqual([]);
            }
          }
        } finally {
          store.dispose();
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // Not vacuous: stores were served, refused, and served after a reload.
    expect(counts.served).toBeGreaterThan(10);
    expect(counts.refused).toBeGreaterThan(10);
    expect(counts.reloadedServed).toBeGreaterThan(5);
    expect(counts.overridden).toBeGreaterThan(30);
  }, 300_000);
});

describe("the resolution a promoted object field relies on", () => {
  const TREE = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .
ex:Doc a owl:Class ; graphql:expose true .
ex:Base a owl:Class ; graphql:abstract true ; graphql:expose true .
ex:Left a owl:Class ; rdfs:subClassOf ex:Base ; graphql:expose true .
ex:Far a owl:Class ; graphql:expose true .
ex:Farther a owl:Class ; rdfs:subClassOf ex:Far ; graphql:expose true .
ex:Farthest a owl:Class ; rdfs:subClassOf ex:Farther ; graphql:expose true .
ex:Hidden a owl:Class ; rdfs:subClassOf ex:Farthest .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Base ; graphql:singular true .
ex:d1 a ex:Doc ; ex:owner ex:x .
ex:x a ex:Left, ex:Farthest, ex:Hidden, ex:NotAClass, [ a owl:Class ] .
ex:y a ex:Left, ex:Hidden .
ex:d2 a ex:Doc ; ex:owner ex:y .
ex:d3 a ex:Doc ; ex:owner ex:l .
ex:l a ex:Left .
ex:d4 a ex:Doc ; ex:owner ex:z .
ex:z a ex:Far .
`;

  it("answers the implementor among a value's types when its most specific type is elsewhere, and nothing for a value of another class", async () => {
    const store = await createStore({ sources: [{ content: TREE }] });
    try {
      const result = await compile(store, { mode: "explicit" });
      const answer = await graphql({
        schema: result.schema,
        source: "{ docs { edges { node { uri owner { __typename } } } } }",
        contextValue: result.createContext(store),
      });
      // d4's owner is no Base at all: it is not served as one.
      expect(answer.errors).toBeUndefined();
      expect(answer.data).toEqual({
        docs: {
          edges: [
            {
              node: {
                uri: "http://example.org/d1",
                owner: { __typename: "Left" },
              },
            },
            {
              node: {
                uri: "http://example.org/d2",
                owner: { __typename: "Left" },
              },
            },
            {
              node: {
                uri: "http://example.org/d3",
                owner: { __typename: "Left" },
              },
            },
            { node: { uri: "http://example.org/d4", owner: null } },
          ],
        },
      });
    } finally {
      store.dispose();
    }
  });

  it("passes over a type the schema does not project for one it does", async () => {
    const store = await createStore({ sources: [{ content: TREE }] });
    try {
      const result = await compile(store, { mode: "explicit" });
      const answer = await graphql({
        schema: result.schema,
        source: '{ node(id: "http://example.org/y") { __typename } }',
        contextValue: result.createContext(store),
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data).toEqual({ node: { __typename: "Left" } });
    } finally {
      store.dispose();
    }
  });
});

describe("an untyped embedded value under an abstract range", () => {
  it("has no type to resolve to, which is why such a field never promotes", async () => {
    const store = await createStore({
      sources: [
        {
          content: `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .
ex:Doc a owl:Class .
ex:Shape a owl:Class ; graphql:abstract true ; graphql:embeddable true .
ex:Square a owl:Class ; rdfs:subClassOf ex:Shape ; graphql:embeddable true .
ex:side a owl:DatatypeProperty ; rdfs:domain ex:Shape .
ex:shape a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Shape ; graphql:singular true .
ex:d1 a ex:Doc ; ex:shape [ ex:side "1" ] .`,
        },
      ],
    });
    try {
      const result = await compile(store);
      const answer = await graphql({
        schema: result.schema,
        source: "{ docs { edges { node { shape { __typename } } } } }",
        contextValue: result.createContext(store),
      });
      expect(answer.errors).toHaveLength(1);
    } finally {
      store.dispose();
    }
  });
});
