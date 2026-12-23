// =============================================================================
// A store that enforces its shapes and cannot be served withholds its data
// on every path, not only at the roots: through the report's focus, a
// result's value, `_meta`, and anything the ontology roots reach. A sweep
// walks every field path from `validation` and the four ontology roots, to
// a bounded depth, and finds nothing of the data but what identifies a
// result's subject and what the report itself states.
// =============================================================================

import {
  createStore,
  DEFINITIONS_GRAPH,
  type Store,
  sparql,
} from "@canonical/ke";
import { expectSelect } from "@canonical/ke/testing";
import {
  type GraphQLField,
  type GraphQLNamedType,
  type GraphQLSchema,
  GraphQLString,
  getNamedType,
  graphql,
  isAbstractType,
  isLeafType,
  isNonNullType,
  isObjectType,
} from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import { executeLocal } from "../../lib/execution/index.js";
import { GATED_FIELDS } from "../../lib/gate/index.js";

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
`;
const DEFINITIONS = `${HEAD}
ex:Thing a owl:Class . ex:Owner a owl:Class .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:secret a owl:DatatypeProperty ; rdfs:domain ex:Owner ; rdfs:range xsd:string .
ex:owner a owl:ObjectProperty, owl:FunctionalProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Owner .
ex:owns a owl:ObjectProperty ; rdfs:domain ex:Owner ; rdfs:range ex:Thing ; owl:inverseOf ex:owner .
ex:S a sh:NodeShape ; sh:targetClass ex:Thing ; sh:property [ sh:path ex:name ; sh:minCount 1 ] .
ex:W a sh:NodeShape ; sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:note ; sh:minCount 1 ; sh:severity sh:Warning ] .`;
const GOOD = `${HEAD}
ex:o a ex:Owner ; ex:secret "s3cr3t" ; rdfs:label "owner-label" .
ex:good a ex:Thing ; ex:name "good-name" ; ex:owner ex:o .`;
const BROKEN = `${GOOD}\nex:bad a ex:Thing ; ex:owner ex:o .`;

/**
 * What only the data says, as JSON strings (an IRI quoted whole, so a
 * property IRI that starts the same does not count): none of it may reach
 * a client of a refused store. The IRIs of `ex:bad` and `ex:good` may: each
 * is the subject of a result.
 */
const DATA_ONLY = [
  '"s3cr3t"',
  '"owner-label"',
  '"good-name"',
  '"http://example.org/o"',
];

let stores: Store[] = [];
afterEach(() => {
  for (const store of stores) store.dispose();
  stores = [];
});

const served = async (data: string) => {
  const store = await createStore({
    sources: [
      { content: DEFINITIONS, graph: DEFINITIONS_GRAPH },
      { content: data },
    ],
    validation: "enforce",
  });
  stores.push(store);
  return { store, result: await compile(store) };
};

/**
 * A selection of every field of `type` to `depth` levels, each under its
 * own alias so that fields of the same name on different types never
 * conflict; a field with a required argument is passed over.
 */
const selectAll = (
  schema: GraphQLSchema,
  type: GraphQLNamedType,
  depth: number,
  next: { n: number },
): string => {
  const parts = ["__typename"];
  const field = (f: GraphQLField<unknown, unknown>) => {
    if (f.args.some((arg) => isNonNullType(arg.type))) return;
    // A class's instances are refused as a whole (tested apart); left in,
    // their refusal would null the parents of every other field beside them.
    if (GATED_FIELDS.has(`${type.name}.${f.name}`)) return;
    const named = getNamedType(f.type);
    const alias = `f${next.n++}: ${f.name}`;
    if (isLeafType(named)) {
      parts.push(alias);
    } else if (depth > 0) {
      parts.push(`${alias} { ${selectAll(schema, named, depth - 1, next)} }`);
    }
  };
  if (isAbstractType(type)) {
    for (const member of schema.getPossibleTypes(type)) {
      parts.push(
        `... on ${member.name} { ${selectAll(schema, member, depth, next)} }`,
      );
    }
  } else if (isObjectType(type)) {
    for (const f of Object.values(type.getFields())) field(f);
  }
  return parts.join(" ");
};

/**
 * Every root the sweep starts from, with the arguments it needs and the
 * depth it walks: from the report, deep enough to cross a focus and an
 * object field; from the ontology roots, which reach entities only through
 * the gated `instances`, enough to cross every schema type once.
 */
const ROOTS: [string, string, number][] = [
  ["validation", "", 7],
  ["ontologies", "", 4],
  ["ontology", '(prefix: "ex")', 4],
  ["ontologyClass", '(uri: "http://example.org/Owner")', 4],
  ["ontologyProperty", '(uri: "http://example.org/secret")', 4],
];

const sweep = async (
  store: Store,
  schema: GraphQLSchema,
  createContext: (s: Store) => never,
) => {
  const answers: string[] = [];
  for (const [root, args, depth] of ROOTS) {
    const query = schema.getQueryType()?.getFields()[root];
    const selection = selectAll(
      schema,
      getNamedType(query?.type) as GraphQLNamedType,
      depth,
      { n: 0 },
    );
    const answer = await graphql({
      schema,
      source: `{ ${root}${args} { ${selection} } }`,
      contextValue: createContext(store),
    });
    // The query is valid: the only errors are the gate's (a refusal on a
    // non-null field may null its parents up to the root).
    for (const error of answer.errors ?? []) {
      expect(error.extensions?.code).toBe("STORE_NOT_CONFORMING");
    }
    answers.push(JSON.stringify(answer.data));
  }
  return answers.join("\n");
};

describe("a refused store withholds its data on every path", () => {
  it("answers no object field of the report's focus", async () => {
    const { store, result } = await served(BROKEN);
    const answer = await executeLocal({
      schema: result.schema,
      source:
        "{ validation { results(first: 5) { edges { node { focus { ... on Thing { uri owner { uri secret } } } } } } } }",
      contextValue: result.createContext(store),
    });
    expect(JSON.stringify(answer)).not.toContain("s3cr3t");
    expect(JSON.stringify(answer)).toContain("http://example.org/bad");
    expect(
      ("errors" in answer ? answer.errors : [])?.map((e) => e.extensions?.code),
    ).toContain("STORE_NOT_CONFORMING");
  });

  it("refuses an extension field on an entity type, which may read the store itself", async () => {
    const store = await createStore({
      sources: [
        { content: DEFINITIONS, graph: DEFINITIONS_GRAPH },
        { content: BROKEN },
      ],
      validation: "enforce",
    });
    stores.push(store);
    const result = await compile(store, {
      extensions: {
        Thing: {
          ownerSecret: {
            type: GraphQLString,
            resolve: async () => {
              const answer = expectSelect(
                await store.query(
                  sparql`SELECT ?v WHERE { ?o <http://example.org/secret> ?v }`,
                ),
              );
              return answer.bindings[0]?.v;
            },
          },
        },
      },
    });
    const answer = await graphql({
      schema: result.schema,
      source:
        "{ validation { results { edges { node { focus { ... on Thing { uri ownerSecret } } } } } } }",
      contextValue: result.createContext(store),
    });
    expect(JSON.stringify(answer.data)).not.toContain("s3cr3t");
    expect(answer.errors?.[0]?.extensions?.code).toBe("STORE_NOT_CONFORMING");
  });

  it("refuses the loaders that find more entities", async () => {
    const { store, result } = await served(BROKEN);
    const context = result.createContext(store);
    await expect(
      context.inverseLoader.load(
        "http://example.org/owner http://example.org/o",
      ),
    ).rejects.toMatchObject({
      extensions: { code: "STORE_NOT_CONFORMING" },
    });
    await expect(
      context.listLoader.load("http://example.org/Thing"),
    ).rejects.toMatchObject({
      extensions: { code: "STORE_NOT_CONFORMING" },
    });
  });

  it("returns nothing of the data from any path below the report or the ontology roots", async () => {
    const refused = await served(BROKEN);
    const withheld = await sweep(
      refused.store,
      refused.result.schema,
      refused.result.createContext as never,
    );
    for (const value of DATA_ONLY) expect(withheld).not.toContain(value);
    // The report still names its subject.
    expect(withheld).toContain('"http://example.org/bad"');
    // Not vacuous: over a store that serves (its report holds only
    // warnings), the same sweep reaches the data through the report.
    const open = await served(GOOD);
    const all = await sweep(
      open.store,
      open.result.schema,
      open.result.createContext as never,
    );
    for (const value of ['"s3cr3t"', '"http://example.org/o"']) {
      expect(all).toContain(value);
    }
  }, 120_000);
});
