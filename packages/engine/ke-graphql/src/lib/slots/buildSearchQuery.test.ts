import { createTestStore } from "@canonical/ke/testing";
import { describe, expect, it } from "vitest";
import { PREFIXES } from "../../testing/index.js";
import buildSearchQuery from "./buildSearchQuery.js";

const EX = "http://example.org/";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

const TTL = `
@prefix ex: <${EX}> .
@prefix rdfs: <${RDFS}> .
@prefix skos: <${SKOS}> .

ex:tagged a ex:Thing ; rdfs:label "Other"@fr , "Match me"@EN .
ex:untagged a ex:Thing ; rdfs:label "Match plain" , "Autre"@fr .
ex:foreign a ex:Thing ; rdfs:label "Match zz"@zz , "Match de"@de .
ex:hidden a ex:Thing ; rdfs:label "Shown" ; skos:prefLabel "Match hidden" .
ex:second a ex:Thing ; skos:prefLabel "Match second" .
ex:least a ex:Thing ; rdfs:label "Match b" , "Match a" .
ex:described a ex:Thing ; rdfs:label "Aardvark" ; rdfs:comment "match in a description" .
<${EX}match/> a ex:Thing .
ex:other a ex:Other ; rdfs:label "Match other type" .
ex:twoA a ex:Special , ex:Thing ; ex:title "Zulu" ; rdfs:label "Alpha two" .
ex:twoB a ex:Thing , ex:Special ; ex:title "Zulu" ; rdfs:label "Alpha two" .
ex:tied a ex:Peer , ex:Special ; ex:title "Yankee" ; rdfs:label "Bravo" .
`;

const GROUPS = [
  {
    types: [{ uri: `${EX}Thing`, depth: 0 }],
    title: [`${RDFS}label`, `${SKOS}prefLabel`],
    description: [`${RDFS}comment`],
  },
];

/** Special and Peer are equally specific; Special reads ex:title. */
const TYPED_GROUPS = [
  ...GROUPS,
  {
    types: [{ uri: `${EX}Special`, depth: 1 }],
    title: [`${EX}title`],
    description: [],
  },
  {
    types: [{ uri: `${EX}Peer`, depth: 1 }],
    title: [`${RDFS}label`],
    description: [],
  },
];

const run = async (
  needle: string,
  lang = "en",
  limit = 100,
  groups: typeof GROUPS = GROUPS,
) => {
  const { store, cleanup } = await createTestStore({
    ttl: TTL,
    prefixes: PREFIXES,
  });
  try {
    const result = (await store.query(
      buildSearchQuery(groups, needle, lang, limit) as never,
    )) as {
      termBindings: { s?: { value: string }; tier?: { value: string } }[];
    };
    return result.termBindings.map(
      (row) => `${row.tier?.value} ${row.s?.value.slice(EX.length)}`,
    );
  } finally {
    cleanup();
  }
};

describe("buildSearchQuery", () => {
  it("reads each label and description as the slots do, and ranks by tier, label and IRI", async () => {
    expect(await run("match")).toEqual([
      // The exact tag in any case, else untagged, else the least tag; the
      // first title predicate with a literal; the least text; the IRI when
      // the local name is empty.
      "1 least",
      "1 foreign",
      "1 tagged",
      "1 untagged",
      "1 second",
      "2 match/",
      "3 described",
    ]);
  });

  it("reads each node by the chains of the one type it is served as", async () => {
    // The most specific type wins, whatever order the types are written in;
    // between equally specific ones, the least IRI (Peer before Special).
    expect(await run("zulu", "en", 100, TYPED_GROUPS)).toEqual([
      "0 twoA",
      "0 twoB",
    ]);
    expect(await run("alpha two", "en", 100, TYPED_GROUPS)).toEqual([]);
    expect(await run("bravo", "en", 100, TYPED_GROUPS)).toEqual(["0 tied"]);
  });

  it("reads another language when asked", async () => {
    expect(await run("autre", "fr")).toEqual(["0 untagged"]);
    expect(await run("autre")).toEqual([]);
  });

  it("matches the text only where it is, as data", async () => {
    expect(await run("2")).toEqual([]);
    expect(await run('" } UNION { ?s ?p ?o')).toEqual([]);
    expect(await run("\\u0022")).toEqual([]);
  });

  it("cuts to the limit after the order, keeping the best", async () => {
    expect(await run("match", "en", 2)).toEqual(["1 least", "1 foreign"]);
  });

  it("answers no match when no group reads a chain", async () => {
    const { store, cleanup } = await createTestStore({
      ttl: TTL,
      prefixes: PREFIXES,
    });
    try {
      const result = (await store.query(
        buildSearchQuery(
          [
            {
              types: [{ uri: `${EX}Thing`, depth: 0 }],
              title: [],
              description: [],
            },
          ],
          "least",
          "en",
          10,
        ) as never,
      )) as { termBindings: { s?: { value: string } }[] };
      expect(result.termBindings.map((row) => row.s?.value)).toEqual([
        `${EX}least`,
      ]);
    } finally {
      cleanup();
    }
  });
});
