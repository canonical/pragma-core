// =============================================================================
// The contract against the engine's own emission: a small graph compiled by
// @canonical/ke-graphql, the implementation the contract was drawn from, the
// hand-written example being the other.
//
// The schema half checks the emission in the compiler's default configuration,
// with `prefixing: "all"` (the contract names no ontology terms, so prefixing
// cannot matter) and with `relay: false`, which must fail by exactly the one
// field relay wiring adds — the control that proves the check has teeth. The
// runtime half selects every field of every contract type and executes it.
// =============================================================================

import { createTestStore } from "@canonical/ke/testing";
import { compile, createStoreQueryFn } from "@canonical/ke-graphql";
import { buildSchema, graphql } from "graphql";
import { describe, expect, it } from "vitest";
import { readContractSdl } from "../../lib/contractSdl.js";
import { satisfiesContract } from "../../lib/satisfiesContract.js";
import { listCoordinates, selectEverything } from "../selectEverything.js";

const SHELF = "https://shelf.example/onto#";
const PREFIXES = { shelf: SHELF };

/** A two-class graph with a rule for each pointer slot and one default. */
const GRAPH = `
@prefix shelf: <${SHELF}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .

shelf:Room a owl:Class ; rdfs:label "Room" .
shelf:Book a owl:Class ; rdfs:label "Book" ;
  graphql:locationFrom shelf:room ;
  graphql:statusFrom shelf:condition ;
  graphql:versionFrom shelf:edition .
shelf:room a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain shelf:Book ; rdfs:range shelf:Room .
shelf:condition a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain shelf:Book ; rdfs:range xsd:string .
shelf:edition a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain shelf:Book ; rdfs:range xsd:string .
shelf:pages a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain shelf:Book ; rdfs:range xsd:integer .
shelf:name a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain shelf:Room ; rdfs:range xsd:string .

shelf:reading-room a shelf:Room ; rdfs:label "Reading room" ; shelf:name "R1" .
shelf:atlas a shelf:Book ;
  rdfs:label "Atlas" ;
  rdfs:comment "Maps of every coast." ;
  shelf:room shelf:reading-room ;
  shelf:condition "worn" ;
  shelf:edition "3rd" ;
  shelf:pages 412 ;
  dcterms:isPartOf shelf:reading-room .
`;

const compileGraph = async (options: Parameters<typeof compile>[2] = {}) => {
  const { store, cleanup } = await createTestStore({
    ttl: GRAPH,
    prefixes: PREFIXES,
  });
  const result = await compile(createStoreQueryFn(store), PREFIXES, options);
  return { result, store, cleanup };
};

const describeViolations = (sdl: string): string[] =>
  satisfiesContract(sdl).violations.map(
    (violation) => `${violation.code}: ${violation.message}`,
  );

describe("the engine's emission subsumes the contract", () => {
  it("in the compiler's default configuration", async () => {
    const { result, cleanup } = await compileGraph();
    cleanup();
    expect(describeViolations(result.sdl)).toEqual([]);
  });

  it("with every generated field prefixed", async () => {
    const { result, cleanup } = await compileGraph({ prefixing: "all" });
    cleanup();
    expect(describeViolations(result.sdl)).toEqual([]);
  });

  it("fails a relay-less compile by exactly the field relay wiring adds", async () => {
    const { result, cleanup } = await compileGraph({ relay: false });
    cleanup();
    const { violations } = satisfiesContract(result.sdl);
    expect(violations.map((violation) => violation.code)).toEqual([
      "FIELD_REMOVED",
    ]);
    expect(violations[0]?.message).toContain("Query.node");
  });
});

describe("every contract field answers on the engine", () => {
  const contract = buildSchema(readContractSdl());
  const { query, coordinates } = selectEverything(contract, {
    "Query.node": `(id: "${SHELF}atlas")`,
    "Query.ontology": `(prefix: "shelf")`,
    "Query.ontologyClass": `(uri: "shelf:Book")`,
    "Query.ontologyProperty": `(uri: "shelf:room")`,
    "EntityMeta.field": `(name: "pages")`,
  });

  it("selects every field of every type the contract declares", () => {
    expect([...coordinates].sort()).toEqual(listCoordinates(contract).sort());
  });

  it("executes the whole selection with no error, slots included", async () => {
    const { result, store, cleanup } = await compileGraph();
    try {
      const contextValue = result.createContext(store);
      const all = await graphql({
        schema: result.schema,
        source: query,
        contextValue,
      });
      expect(all.errors?.map((error) => error.message) ?? []).toEqual([]);
      const slots = await graphql({
        schema: result.schema,
        contextValue,
        source: `{ node(id: "${SHELF}atlas") { _meta { slots {
          label category description facts { name value }
          location { name node { uri } } parent { name value }
          status { value } version { value }
        } } } }`,
      });
      expect(slots.errors).toBeUndefined();
      expect(slots.data?.node).toEqual({
        _meta: {
          slots: {
            label: "Atlas",
            category: "Book",
            description: "Maps of every coast.",
            facts: [
              { name: "condition", value: "worn" },
              { name: "edition", value: "3rd" },
              { name: "pages", value: "412" },
            ],
            location: { name: "room", node: { uri: `${SHELF}reading-room` } },
            parent: { name: "isPartOf", value: `${SHELF}reading-room` },
            status: { value: "worn" },
            version: { value: "3rd" },
          },
        },
      });
    } finally {
      cleanup();
    }
  });
});
