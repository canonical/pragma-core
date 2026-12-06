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
import { compile } from "@canonical/ke-graphql";
import { buildSchema, graphql } from "graphql";
import { describe, expect, it } from "vitest";
import { selectEverything } from "../../conformance/checkContractFields.js";
import {
  CONFORMANCE_CORPUS,
  checkContractFields,
  checkCorpusLists,
  checkCorpusSearch,
  checkCorpusSlots,
} from "../../conformance/index.js";
import { readContractSdl } from "../../lib/contractSdl.js";
import { satisfiesContract } from "../../lib/satisfiesContract.js";
import { corpusToTurtle } from "../corpusTurtle.js";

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

const compileGraph = async (options: Parameters<typeof compile>[1] = {}) => {
  const { store, cleanup } = await createTestStore({
    ttl: GRAPH,
    prefixes: PREFIXES,
  });
  const result = await compile(store, options);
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

  it("without the validation report's types", async () => {
    const { result, cleanup } = await compileGraph({ validationReport: false });
    cleanup();
    expect(result.sdl).not.toContain("type ValidationReport");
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
  it("selects every field of every type the contract declares", () => {
    const contract = buildSchema(readContractSdl());
    const { coordinates } = selectEverything(contract, {});
    const declared = Object.values(contract.getTypeMap()).flatMap((type) =>
      !type.name.startsWith("__") && "getFields" in type
        ? Object.keys(type.getFields()).map((field) => `${type.name}.${field}`)
        : [],
    );
    expect([...coordinates].sort()).toEqual(declared.sort());
  });

  it("executes the whole selection with no error", async () => {
    const { result, store, cleanup } = await compileGraph();
    try {
      const contextValue = result.createContext(store);
      expect(
        await checkContractFields(
          (source, variableValues) =>
            graphql({
              schema: result.schema,
              source,
              variableValues,
              contextValue,
            }),
          {
            node: `${SHELF}atlas`,
            prefix: "shelf",
            ontologyClass: "shelf:Book",
            ontologyProperty: "shelf:room",
            field: "pages",
            search: "atlas",
          },
        ),
      ).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("reports a sample that names nothing, rather than passing vacuously", async () => {
    const { result, store, cleanup } = await compileGraph();
    try {
      const contextValue = result.createContext(store);
      expect(
        await checkContractFields(
          (source) => graphql({ schema: result.schema, source, contextValue }),
          {
            node: `${SHELF}nothing`,
            prefix: "nothing",
            ontologyClass: "shelf:Nothing",
            ontologyProperty: "shelf:nothing",
            field: "nothing",
            search: "nothing",
          },
        ),
      ).toEqual([
        "Query.node found nothing for the sample",
        "Query.ontology found nothing for the sample",
        "Query.ontologyClass found nothing for the sample",
        "Query.ontologyProperty found nothing for the sample",
        "Query.search found nothing for the sample",
      ]);
    } finally {
      cleanup();
    }
  });

  it("answers the slots its rules and defaults give", async () => {
    const { result, store, cleanup } = await compileGraph();
    try {
      const slots = await graphql({
        schema: result.schema,
        contextValue: result.createContext(store),
        source: `{ node(id: "${SHELF}atlas") { _meta { slots {
          label category description { text mentions { uri } } facts { name value }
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
            description: { text: "Maps of every coast.", mentions: [] },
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

describe("the engine answers the conformance corpus", () => {
  const compileCorpus = async (options: Parameters<typeof compile>[1] = {}) => {
    const prefixes = {
      [CONFORMANCE_CORPUS.prefix]: CONFORMANCE_CORPUS.namespace,
    };
    const { store, cleanup } = await createTestStore({
      ttl: corpusToTurtle(CONFORMANCE_CORPUS),
      prefixes,
    });
    const result = await compile(store, options);
    return { result, store, cleanup };
  };

  it.each([true, false])(
    "serves every slot of every node exactly as the corpus expects, local-name tiers included (report types: %s)",
    async (validationReport) => {
      const { result, store, cleanup } = await compileCorpus({
        validationReport,
      });
      try {
        const contextValue = result.createContext(store);
        expect(
          await checkCorpusSlots(
            (source, variableValues) =>
              graphql({
                schema: result.schema,
                source,
                variableValues,
                contextValue,
              }),
            { optional: ["localNameTiers"] },
          ),
        ).toEqual([]);
      } finally {
        cleanup();
      }
    },
  );

  it("finds every search of the corpus, in its order and pages", async () => {
    const { result, store, cleanup } = await compileCorpus();
    try {
      const contextValue = result.createContext(store);
      expect(
        await checkCorpusSearch((source, variableValues) =>
          graphql({
            schema: result.schema,
            source,
            variableValues,
            contextValue,
          }),
        ),
      ).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("lists superclasses, subclasses, classes and properties in their order and pages", async () => {
    const { result, store, cleanup } = await compileCorpus();
    try {
      const contextValue = result.createContext(store);
      expect(
        await checkCorpusLists((source, variableValues) =>
          graphql({
            schema: result.schema,
            source,
            variableValues,
            contextValue,
          }),
        ),
      ).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("names the node and both answers when a slot differs", async () => {
    const failures = await checkCorpusSlots(async (_source, variables) =>
      variables?.id === `${CONFORMANCE_CORPUS.namespace}a`
        ? { errors: [{ message: "boom" }] }
        : variables?.id === `${CONFORMANCE_CORPUS.namespace}b`
          ? { data: { node: null } }
          : {
              data: {
                node: {
                  _meta: {
                    fields: [],
                    type: {
                      _meta: {
                        title: "wrong",
                        titleFr: "wrong",
                        label: null,
                        labelFr: null,
                      },
                    },
                    slots: {
                      label: "wrong",
                      labelFr: "wrong",
                      category: "wrong",
                      categoryFr: "wrong",
                      description: null,
                      descriptionFr: null,
                      facts: [],
                      location: null,
                      parent: null,
                      status: null,
                      version: null,
                    },
                  },
                },
              },
            },
    );
    expect(failures[0]).toBe(`${CONFORMANCE_CORPUS.namespace}a: boom`);
    expect(failures[1]).toBe(`${CONFORMANCE_CORPUS.namespace}b: no node`);
    expect(failures[2]).toContain('"label":"wrong"');
    // Only the required part: no option was declared.
    expect(failures).toHaveLength(
      Object.keys(CONFORMANCE_CORPUS.required).length,
    );
  });
});
