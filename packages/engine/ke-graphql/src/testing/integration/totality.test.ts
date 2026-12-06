// =============================================================================
// Totality, as a property: over generated small graphs and shapes, whenever
// a store that enforces its shapes conforms, no promoted field resolves to
// null or to an error; equivalently, whenever a promoted field would, the
// store does not conform. Queries run through graphql-js directly, around
// the executor's refusal, so the resolvers themselves are what is checked.
// =============================================================================

import { createStore } from "@canonical/ke";
import {
  type GraphQLField,
  type GraphQLObjectType,
  graphql,
  isNonNullType,
} from "graphql";
import { describe, expect, it } from "vitest";
import { CompilationError, compile } from "../../lib/compiler/index.js";
import { storeRefusal } from "../../lib/execution/index.js";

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

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .

ex:Doc a owl:Class .
ex:Ref a owl:Class .
ex:Other a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:integer .
ex:ratio a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:double .
ex:flag a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:boolean .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Ref ; graphql:singular true .
`;

const SUBCLASSES = [
  "",
  "ex:SubRef a owl:Class ; rdfs:subClassOf ex:Ref .",
  "ex:SubRef rdfs:subClassOf ex:Ref .",
  "ex:SubRef a owl:Class ; rdfs:subClassOf ex:Ref ; graphql:abstract true .",
];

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

const EXTRAS = [
  "",
  "",
  "sh:severity sh:Warning ;",
  'sh:defaultValue "d" ;',
  "sh:maxCount 1 ;",
];

const OWNER_PINS = [
  "",
  "sh:class ex:Ref ;",
  "sh:nodeKind sh:IRI ;",
  "sh:class ex:Ref ; sh:nodeKind sh:IRI ;",
  "sh:class ex:SubRef ; sh:nodeKind sh:IRI ;",
];

const LITERALS = [
  "",
  '"text"',
  '"text"@en',
  '"other"@fr',
  "7",
  '"2147483648"^^xsd:integer',
  '"99999999999999999999"^^xsd:integer',
  '"1.5"^^xsd:double',
  '"INF"^^xsd:double',
  '"NaN"^^xsd:double',
  "true",
  "ex:r1",
  "[ a ex:Ref ]",
];

const OWNERS = [
  "",
  "ex:r1",
  "ex:s1",
  "ex:untyped",
  "ex:o1",
  "[ a ex:Ref ]",
  '"r1"',
  "ex:r1, ex:o1",
];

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

/**
 * One generated graph: definitions, one node shape on ex:Doc, and data.
 * Each value meets its shape more often than not, so that both conforming
 * and broken stores come out.
 */
const generate = (pick: ReturnType<typeof createRandom>): string => {
  const properties: string[] = [];
  const values: Record<string, () => string> = {};
  for (const name of ["title", "count", "ratio", "flag"]) {
    const datatype = pick(DATATYPES[name] as readonly string[]);
    properties.push(
      `sh:property [ sh:path ex:${name} ; sh:minCount ${pick([0, 1, 1])} ; ${datatype} ${pick(EXTRAS)} ]`,
    );
    values[name] = () =>
      pick([true, true, false])
        ? (FITTING[datatype] as string)
        : pick(LITERALS);
  }
  properties.push(
    `sh:property [ sh:path ex:owner ; sh:minCount ${pick([0, 1, 1])} ; ${pick(OWNER_PINS)} ${pick(EXTRAS)} ]`,
  );
  values.owner = () => (pick([true, false]) ? "ex:r1" : pick(OWNERS));
  const docs = [1, 2].map((n) => {
    const facts = Object.entries(values)
      .map(([name, value]) => [name, value()])
      .filter(([, value]) => value !== "")
      .map(([name, value]) => `ex:${name} ${value}`);
    return `ex:d${n} a ex:Doc${facts.length > 0 ? ` ; ${facts.join(" ; ")}` : ""} .`;
  });
  return `${HEAD}
${pick(SUBCLASSES)}
ex:r1 a ex:Ref .
ex:s1 a ex:SubRef .
ex:o1 a ex:Other .
ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  ${properties.join(" ;\n  ")} .
${docs.join("\n")}`;
};

/** The selection of one field: a scalar as is, an object by its identity. */
const select = (field: GraphQLField<unknown, unknown>): string =>
  String(field.type).match(/^(String|Int|Float|Boolean)!$/)
    ? field.name
    : `${field.name} { __typename }`;

describe("totality of promoted fields", () => {
  it("never resolves a promoted field to null or an error on a store that conforms", async () => {
    const pick = createRandom(20261206);
    let conformingWithPromotions = 0;
    let caughtByValidation = 0;
    for (let round = 0; round < 400; round++) {
      const ttl = generate(pick);
      const store = await createStore({
        sources: [{ content: ttl }],
        validation: "enforce",
      });
      try {
        // A shape that contradicts the ontology (a datatype against the
        // range) refuses the compile: no schema, nothing to resolve.
        const result = await compile(store).catch((error: unknown) => {
          if (error instanceof CompilationError) return undefined;
          throw error;
        });
        if (result === undefined) {
          continue;
        }
        const doc = result.schema.getType("Doc") as GraphQLObjectType;
        const promoted = Object.values(doc.getFields()).filter(
          (field) =>
            isNonNullType(field.type) &&
            !["uri", "_meta"].includes(field.name) &&
            !String(field.type).startsWith("["),
        );
        if (promoted.length === 0) {
          continue;
        }
        const selection = promoted.map(select).join(" ");
        const answer = await graphql({
          schema: result.schema,
          source: `{ docs { edges { node { ${selection} } } } }`,
          contextValue: result.createContext(store),
        });
        const broken = answer.errors !== undefined || answer.data === null;
        const conforms = storeRefusal(store) === undefined;
        if (conforms) {
          conformingWithPromotions++;
        } else if (broken) {
          caughtByValidation++;
        }
        // Validation passes ⇒ every promoted field answers a value.
        expect({ conforms, broken, errors: answer.errors, ttl }).toMatchObject(
          conforms ? { broken: false } : { conforms: false },
        );
      } finally {
        store.dispose();
      }
    }
    // Not vacuous: both sides of the property were reached.
    expect(conformingWithPromotions).toBeGreaterThan(20);
    expect(caughtByValidation).toBeGreaterThan(20);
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

  it("answers the implementor among a value's types when its most specific type is elsewhere", async () => {
    const store = await createStore({ sources: [{ content: TREE }] });
    try {
      const result = await compile(store, { mode: "explicit" });
      const answer = await graphql({
        schema: result.schema,
        source: "{ docs { edges { node { uri owner { __typename } } } } }",
        contextValue: result.createContext(store),
      });
      // d4's owner is no Base at all: nothing among its types fits, which
      // is the error validation exists to prevent.
      expect(answer.errors?.map((e) => e.path?.join("."))).toEqual([
        "docs.edges.3.node.owner",
      ]);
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
