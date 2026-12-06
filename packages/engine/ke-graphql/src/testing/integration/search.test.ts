// =============================================================================
// Search, mentions and the paged TBox lists end to end, through a compiled
// schema and a live store: what a site reads to find things, to follow a
// text's links, and to walk a class tree.
// =============================================================================

import { createTestStore } from "@canonical/ke/testing";
import { type GraphQLSchema, graphql } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import { assertData, nodesOf, PREFIXES } from "../index.js";

const EX = "http://example.org/";

const SEARCH_TTL = `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

ex:Thing a owl:Class ; rdfs:label "Thing" .
ex:Right a owl:Class ; rdfs:subClassOf ex:Thing .
ex:Left a owl:Class ; rdfs:subClassOf ex:Thing .
ex:Both a owl:Class ; rdfs:subClassOf ex:Right , ex:Left .

ex:rank-b a ex:Thing ; rdfs:label "Ranked two" .
ex:rank-a a ex:Thing ; rdfs:label "Ranked"@en , "Classé"@fr .
ex:rank-e a ex:Thing ; rdfs:label "Unranked" .
ex:rank-c a ex:Thing ; rdfs:label "Unranked" .
ex:rank-d a ex:Thing ; rdfs:label "Zed" ; rdfs:comment "Ranked by its description" .
ex:rank-f a ex:Thing ; rdfs:label "Aardvark" ; rdfs:comment "Ranked last, by its description" .
ex:rank-g a ex:Thing ; rdfs:label "A ranked label" .
ex:rankless a ex:Thing .
<${EX}dir/> a ex:Thing .
ex:astral-a a ex:Thing ; rdfs:label "Astral \u{1F600}" .
ex:astral-b a ex:Thing ; rdfs:label "Astral \u{FF5E}" .
ex:shown a ex:Thing ; rdfs:label "Shown" ; skos:prefLabel "Secret" .
ex:both a ex:Both ; rdfs:label "Both one" .
ex:linker a ex:Thing ; rdfs:label "Linker" ;
  rdfs:comment "See [a](${EX}rank-a), [b](ex:rank-b), [again](<${EX}rank-a>), [class](ex:Left), ![enc](http%3A%2F%2Fexample.org%2Frank-c), [broken](%E0%A4%A), [none](ex:nowhere), [empty](<>) and <ex:rank-d>." .
`;

let schema: GraphQLSchema;
let context: CompilerContext;
let cleanup: () => void;

beforeAll(async () => {
  const test = await createTestStore({ ttl: SEARCH_TTL, prefixes: PREFIXES });
  cleanup = test.cleanup;
  const result = await compile(test.store, {});
  schema = result.schema;
  context = result.createContext(test.store);
});

afterAll(() => cleanup());

const SEARCH = `query ($text: String!, $first: Int, $after: String, $lang: String) {
  search(text: $text, first: $first, after: $after, lang: $lang) {
    edges { cursor node { uri } }
    pageInfo { hasNextPage endCursor }
  }
}`;

interface SearchPage {
  edges: { cursor: string; node: { uri: string } }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

const search = async (
  variableValues: Record<string, unknown>,
): Promise<SearchPage> => {
  const result = await graphql({
    schema,
    source: SEARCH,
    variableValues,
    contextValue: context,
  });
  expect(result.errors).toBeUndefined();
  assertData(result);
  return result.data.search as SearchPage;
};

const found = async (variableValues: Record<string, unknown>) =>
  (await search(variableValues)).edges.map((edge) =>
    edge.node.uri.slice(EX.length),
  );

const readErrors = async (
  source: string,
  variableValues?: Record<string, unknown>,
): Promise<string[]> =>
  (
    (await graphql({ schema, source, variableValues, contextValue: context }))
      .errors ?? []
  ).map((error) => error.message);

describe("search", () => {
  it("ranks an equal label, a label it starts, a label it is in, then a description", async () => {
    // rank-c and rank-e share a label: their IRIs decide. rank-g's label and
    // rank-f's sort before the labels that rank above them.
    expect(await found({ text: "RANKED" })).toEqual([
      "rank-a",
      "rank-b",
      "rank-g",
      "rank-c",
      "rank-e",
      "rank-f",
      "rank-d",
    ]);
  });

  it("orders labels by code point, a character past U+FFFF after one below it", async () => {
    expect(await found({ text: "astral" })).toEqual(["astral-b", "astral-a"]);
  });

  it("finds a node by its whole IRI when its IRI ends in a separator", async () => {
    expect(await found({ text: "dir/" })).toEqual(["dir/"]);
  });

  it("reads the label in the language asked for, a null one as the default", async () => {
    expect(await found({ text: "classé", lang: "fr" })).toEqual(["rank-a"]);
    expect(await found({ text: "classé", lang: null })).toEqual([]);
  });

  it("matches a label that is a local name, and drops a candidate the slots do not show", async () => {
    expect(await found({ text: "rankless" })).toEqual(["rankless"]);
    // skos:prefLabel holds "Secret", but rdfs:label answers the label.
    expect(await found({ text: "secret" })).toEqual([]);
  });

  it("trims the text and answers nothing for an empty one", async () => {
    expect(await found({ text: "  linker  " })).toEqual(["linker"]);
    expect(await found({ text: "" })).toEqual([]);
    expect(await found({ text: "   " })).toEqual([]);
  });

  it("treats the text as literal: quotes, escapes, patterns and a lone surrogate find nothing", async () => {
    for (const text of ['"\\', "\\u0022) }", "r.nked", "rank*", "\uD800"]) {
      expect(await found({ text })).toEqual([]);
    }
  });

  it("pages by first and after, and refuses a negative first or an over-long text", async () => {
    const first = await search({ text: "rank", first: 2 });
    expect(first.edges.map((edge) => edge.node.uri)).toEqual([
      `${EX}rank-a`,
      `${EX}rank-b`,
    ]);
    expect(first.pageInfo.hasNextPage).toBe(true);
    expect(
      await found({ text: "rank", first: 2, after: first.pageInfo.endCursor }),
    ).toEqual(["rankless", "rank-g"]);
    expect(await readErrors(SEARCH, { text: "rank", first: -1 })).toEqual([
      'Argument "first" must be a non-negative integer',
    ]);
    expect(await readErrors(SEARCH, { text: "x".repeat(257) })).toEqual([
      'Argument "text" must be at most 256 characters',
    ]);
  });

  it("renames a class named Search, whose root field would be the contract's", async () => {
    const test = await createTestStore({
      ttl: `${SEARCH_TTL}\nex:Search a owl:Class .\nex:query a ex:Search ; rdfs:label "Query" .`,
      prefixes: PREFIXES,
    });
    try {
      const result = await compile(test.store, {});
      expect(result.schema.getType("ExSearch")).toBeDefined();
      expect(
        result.diagnostics
          .filter((d) => d.code === "M004")
          .map((d) => d.message),
      ).toEqual([expect.stringContaining("type name Search collides")]);
      const answer = await graphql({
        schema: result.schema,
        source: '{ search(text: "query") { edges { node { uri } } } }',
        contextValue: result.createContext(test.store),
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.search).toEqual({
        edges: [{ node: { uri: `${EX}query` } }],
      });
    } finally {
      test.cleanup();
    }
  });

  it("finds nothing in a schema with no types", async () => {
    const test = await createTestStore({
      ttl: SEARCH_TTL,
      prefixes: PREFIXES,
    });
    try {
      const result = await compile(test.store, { mode: "explicit" });
      const answer = await graphql({
        schema: result.schema,
        source: '{ search(text: "rank") { edges { node { uri } } } }',
        contextValue: result.createContext(test.store),
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.search).toEqual({ edges: [] });
    } finally {
      test.cleanup();
    }
  });
});

describe("search over more matches than it ranks", () => {
  // 1001 fillers whose IRIs sort first: their labels hold a space ("%20"
  // once encoded), a French label holds "2", and none matches "2" in English.
  const crowdTtl = [
    `@prefix ex: <${EX}> .`,
    "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    "ex:Thing a owl:Class .",
    ...Array.from(
      { length: 1001 },
      (_, index) =>
        `ex:a${String(index).padStart(4, "0")} a ex:Thing ; rdfs:label "Filler word"@en , "Mot 2"@fr .`,
    ),
    'ex:heading a ex:Thing ; rdfs:label "Heading 2" .',
  ].join("\n");

  it("lets no encoding or other-language match crowd out a true one", async () => {
    const test = await createTestStore({ ttl: crowdTtl, prefixes: PREFIXES });
    try {
      const result = await compile(test.store, {});
      const answer = await graphql({
        schema: result.schema,
        source: '{ search(text: "2", first: 100) { edges { node { uri } } } }',
        contextValue: result.createContext(test.store),
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.search).toEqual({
        edges: [{ node: { uri: `${EX}heading` } }],
      });
    } finally {
      test.cleanup();
    }
  });
});

describe("mentions", () => {
  it("lists the things a text links to, once each, in the order of their first link", async () => {
    const result = await graphql({
      schema,
      source: `{ node(id: "${EX}linker") { _meta { slots {
        description { text mentions { uri } }
      } } } }`,
      contextValue: context,
    });
    expect(result.errors).toBeUndefined();
    assertData(result);
    const description = (
      result.data.node as {
        _meta: { slots: { description: { text: string; mentions: unknown } } };
      }
    )._meta.slots.description;
    expect(description.text).toMatch(/^See \[a\]/);
    expect(description.mentions).toEqual(
      ["rank-a", "rank-b", "Left", "rank-c", "rank-d"].map((local) => ({
        uri: `${EX}${local}`,
      })),
    );
  });
});

describe("the TBox lists", () => {
  const readList = async (source: string): Promise<string[]> => {
    const result = await graphql({ schema, source, contextValue: context });
    expect(result.errors).toBeUndefined();
    assertData(result);
    const [root] = Object.values(result.data) as Record<string, unknown>[];
    const [list] = Object.values(root as Record<string, unknown>);
    return nodesOf<{ uri: string }>(list).map((node) => node.uri);
  };

  it("lists superclasses nearest first, by IRI at one distance, and pages them", async () => {
    expect(
      await readList(
        '{ ontologyClass(uri: "ex:Both") { superclasses { edges { node { uri } } } } }',
      ),
    ).toEqual([`${EX}Left`, `${EX}Right`, `${EX}Thing`]);
    expect(
      await readList(
        `{ ontologyClass(uri: "ex:Both") { superclasses(first: 1, after: "${Buffer.from(`${EX}Left`).toString("base64")}") { edges { node { uri } } } } }`,
      ),
    ).toEqual([`${EX}Right`]);
  });

  it("lists subclasses, a namespace's classes and properties by IRI", async () => {
    expect(
      await readList(
        '{ ontologyClass(uri: "ex:Thing") { subclasses { edges { node { uri } } } } }',
      ),
    ).toEqual([`${EX}Left`, `${EX}Right`]);
    expect(
      await readList(
        '{ ontology(prefix: "ex") { classes { edges { node { uri } } } } }',
      ),
    ).toEqual([`${EX}Both`, `${EX}Left`, `${EX}Right`, `${EX}Thing`]);
    expect(
      await readList(
        '{ ontology(prefix: "ex") { properties(first: 0) { edges { node { uri } } } } }',
      ),
    ).toEqual([]);
  });
});
