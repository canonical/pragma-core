// =============================================================================
// A store that enforces its shapes, served: while its latest run failed or
// has a violation, every operation but the report and introspection answers
// one STORE_NOT_CONFORMING error and no data; a store free of violations is
// served through the same schema; every answer is whole or refused; and the
// schema is the same in every mode.
// =============================================================================

import {
  createStore,
  DEFINITIONS_GRAPH,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import { type ExecutionResult, graphql } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  compile,
  compileFromExtraction,
  serializeExtraction,
} from "../../lib/compiler/index.js";
import { executeLocal } from "../../lib/execution/index.js";
import { STORE_NOT_CONFORMING, storeRefusal } from "../../lib/gate/index.js";

const DEFINITIONS = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:Doc a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .
ex:note a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .

ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ;
    sh:message "A document needs a title." ] ;
  sh:property [ sh:path ex:note ; sh:minCount 1 ; sh:severity sh:Warning ] .
`;
const GOOD = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" .
ex:d2 a ex:Doc ; ex:title "Two" .
`;
const BROKEN = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" .
ex:d2 a ex:Doc .
`;

const DOCS = "{ docs { edges { node { uri title } } } }";
const REPORT =
  "{ __typename validation { violationFree results(first: 5) { edges { node { focusUri message } } } } }";

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** A store with `ttl` in its definitions graph, and the schema compiled from it. */
const bootStore = async (ttl: string, validation: ValidationMode) => {
  const store = await createStore({
    sources: [{ content: ttl, graph: DEFINITIONS_GRAPH }],
    validation,
  });
  cleanups.push(() => store.dispose());
  const api = await compile(store);
  return {
    store,
    api,
    run: (source: string, over: Store = store) =>
      executeLocal({
        schema: api.schema,
        source,
        contextValue: api.createContext(over),
      }) as Promise<ExecutionResult>,
  };
};

/** The single refusal of a result, or undefined. */
const refusalOf = (result: ExecutionResult) => {
  if (result.data !== undefined || result.errors?.length !== 1) {
    return undefined;
  }
  return result.errors[0]?.extensions;
};

describe("a refused store", () => {
  it("answers its report and introspection, and refuses everything else with one error", async () => {
    const { run } = await bootStore(BROKEN, "enforce");
    const refused = await run(DOCS);
    expect(refused.data).toBeUndefined();
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors?.[0]?.extensions).toEqual({
      code: STORE_NOT_CONFORMING,
      reason: "violations",
      violations: 1,
      first: {
        focus: "http://example.org/d2",
        path: "<http://example.org/title>",
        message: "A document needs a title.",
      },
    });
    expect(refused.errors?.[0]?.message).toBe(
      "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
    );
    const report = await run(REPORT);
    expect(report.errors).toBeUndefined();
    expect(report.data).toMatchObject({
      __typename: "Query",
      validation: { violationFree: false },
    });
    const introspection = await run("{ __schema { queryType { name } } }");
    expect(introspection.errors).toBeUndefined();
  });

  it("names the report's subjects without their data, and refuses a data root even through a fragment", async () => {
    const { run } = await bootStore(BROKEN, "enforce");
    const identity = await run(
      "{ validation { results { edges { node { focus { __typename uri } } } } } }",
    );
    expect(identity.errors).toBeUndefined();
    expect(JSON.stringify(identity.data)).toContain("http://example.org/d2");
    const viaFocus = await run(
      "{ validation { results { edges { node { focus { ... on Doc { title } } } } } } }",
    );
    expect(viaFocus.errors?.length).toBeGreaterThan(0);
    for (const error of viaFocus.errors ?? []) {
      expect(error.extensions?.code).toBe(STORE_NOT_CONFORMING);
    }
    expect(JSON.stringify(viaFocus.data)).not.toContain("One");
    const viaFragment = await run(
      "{ ...Docs } fragment Docs on Query { docs { edges { node { uri } } } }",
    );
    expect(refusalOf(viaFragment)).toMatchObject({ reason: "violations" });
  });

  it("serves a store free of violations and refuses one with a violation, through one schema", async () => {
    const { run } = await bootStore(BROKEN, "enforce");
    const good = await bootStore(GOOD, "enforce");
    expect(refusalOf(await run(DOCS))).toMatchObject({ reason: "violations" });
    const served = await run(DOCS, good.store);
    expect(served.errors).toBeUndefined();
    expect(served.data).toEqual({
      docs: {
        edges: [
          { node: { uri: "http://example.org/d1", title: "One" } },
          { node: { uri: "http://example.org/d2", title: "Two" } },
        ],
      },
    });
  });

  it("never refuses for warnings", async () => {
    const { store, run } = await bootStore(GOOD, "enforce");
    expect(store.validation?.results.length).toBeGreaterThan(0);
    expect(storeRefusal(store)).toBeUndefined();
    expect((await run(DOCS)).errors).toBeUndefined();
  });

  it("refuses a run that could not complete, with its reason", async () => {
    const { run } = await bootStore(
      `${GOOD}\nex:Fails sh:targetNode ex:d1 ; sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .`,
      "enforce",
    );
    const refused = await run(DOCS);
    expect(refusalOf(refused)).toMatchObject({ reason: "failed" });
    expect(refused.errors?.[0]?.message).toBe(
      "The store could not validate its data, so this schema does not serve it; query `validation` for the report.",
    );
    expect(refused.errors?.[0]?.extensions?.error).toBe(
      "SHACL: a SPARQL constraint reported a failure",
    );
  });

  it("serves a store that does not enforce its shapes, whatever store the schema came from", async () => {
    const enforcing = await createStore({
      sources: [{ content: GOOD, graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
    });
    const artifact = serializeExtraction(
      (await compile(enforcing)).extraction,
      "0",
    );
    enforcing.dispose();
    const off = await createStore({ sources: [{ content: BROKEN }] });
    cleanups.push(() => off.dispose());
    const result = compileFromExtraction(artifact);
    const served = (await executeLocal({
      schema: result.schema,
      source: DOCS,
      contextValue: result.createContext(off),
    })) as ExecutionResult;
    expect(served.errors).toBeUndefined();
    expect(storeRefusal(off)).toBeUndefined();
  });

  it("names a store with no recorded run as its own reason, and tells the client to ask again", async () => {
    const store = {
      validation: undefined,
      validationMode: "enforce",
    } as unknown as Store;
    expect(storeRefusal(store)).toMatchObject({ reason: "validating" });
    const { run } = await bootStore(GOOD, "enforce");
    const refused = await run(DOCS, store);
    expect(refusalOf(refused)).toMatchObject({ reason: "validating" });
    expect(refused.errors?.[0]?.message).toBe(
      "The store has not validated its data yet; send the operation again.",
    );
  });

  it("states a message with no property for a constraint on the node itself", async () => {
    const store = await createStore({
      sources: [
        {
          content: `${GOOD}\nex:Closed sh:targetNode ex:d1 ; sh:class ex:Missing ; sh:message "Not a missing thing" .`,
          graph: DEFINITIONS_GRAPH,
        },
      ],
      validation: "enforce",
    });
    cleanups.push(() => store.dispose());
    expect(storeRefusal(store)?.message).toContain(
      "the first on <http://example.org/d1>: Not a missing thing. Query",
    );
  });
});

describe("what the gate covers", () => {
  it("answers the ontology roots, and refuses a class's instances", async () => {
    const { store, api, run } = await bootStore(BROKEN, "enforce");
    const CLASS = '{ ontologyClass(uri: "http://example.org/Doc") { label }';
    expect(await run(`${CLASS} }`)).toEqual({
      data: { ontologyClass: { label: "Doc" } },
    });
    const INSTANCES =
      '{ ontologyClass(uri: "http://example.org/Doc") { instanceCount instances { edges { node { uri } } } } }';
    expect(refusalOf(await run(INSTANCES))).toMatchObject({
      reason: "violations",
    });
    // Through graphql-js itself, each field that reads the data refuses.
    const raw = await graphql({
      schema: api.schema,
      source: INSTANCES,
      contextValue: api.createContext(store),
    });
    expect(raw.errors?.length).toBeGreaterThan(0);
    for (const error of raw.errors ?? []) {
      expect(error.extensions?.code).toBe(STORE_NOT_CONFORMING);
    }
  });

  it("counts every violation in the operator's message", async () => {
    const { store } = await bootStore(
      BROKEN.replace('ex:d1 a ex:Doc ; ex:title "One" .', "ex:d1 a ex:Doc ."),
      "enforce",
    );
    expect(storeRefusal(store)?.message).toContain("2 violations, the first");
  });
});

describe("an answer over a store that enforces its shapes", () => {
  it("drains @defer before it answers, so the payloads arrive as one result", async () => {
    const store = await createStore({
      sources: [{ content: GOOD, graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
    });
    cleanups.push(() => store.dispose());
    const api = await compile(store, { incremental: true });
    const result = (await executeLocal({
      schema: api.schema,
      source: "{ docs { edges { node { uri ... @defer { title } } } } }",
      contextValue: api.createContext(store),
    })) as ExecutionResult;
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      docs: { edges: [{ node: { title: "One" } }, { node: { title: "Two" } }] },
    });
  });
});

describe("the schema is the same in every mode", () => {
  it("prints the same SDL under off, report and enforce", async () => {
    const sdlUnder = async (validation: ValidationMode) => {
      const store = await createStore({
        sources: [{ content: BROKEN, graph: DEFINITIONS_GRAPH }],
        validation,
      });
      try {
        return (await compile(store)).sdl;
      } finally {
        store.dispose();
      }
    };
    const off = await sdlUnder("off");
    expect(off).toContain("# validated-store: false");
    expect(off).toContain("  title: String\n");
    expect(await sdlUnder("report")).toBe(off);
    expect(await sdlUnder("enforce")).toBe(off);
  });
});
