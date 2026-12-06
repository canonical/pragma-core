// =============================================================================
// A store that enforces its shapes, served: while its latest run is missing,
// failed or has a violation, every operation but the report and
// introspection answers one STORE_NOT_CONFORMING error and no data; the next
// reload free of violations serves again; and no response ever carries a
// promoted field as null, even while the store reloads under load.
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
import { type ExecutionResult, GraphQLSchema } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import { createGraphQLHandler } from "../../http/index.js";
import {
  compile,
  compileFromExtraction,
  serializeExtraction,
} from "../../lib/compiler/index.js";
import createSchemaPlugin from "../../lib/createSchemaPlugin.js";
import { executeLocal } from "../../lib/execution/index.js";
import { STORE_NOT_CONFORMING, storeRefusal } from "../../lib/gate/index.js";
import type { SchemaPluginApi } from "../../lib/index.js";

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

/** A store over a file the test rewrites, with the schema plugin. */
const fileStore = async (ttl: string, validation: ValidationMode) => {
  const dir = mkdtempSync(join(tmpdir(), "ke-graphql-enforce-"));
  const file = join(dir, "graph.ttl");
  writeFileSync(file, ttl);
  const store = await createStore({
    sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }],
    validation,
    plugins: [createSchemaPlugin()],
  });
  cleanups.push(() => {
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const api = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
  return {
    store,
    api,
    write: (content: string) => writeFileSync(file, content),
    run: (source: string, schema = api.schema) =>
      executeLocal({
        schema,
        source,
        contextValue: api.createContext(store),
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
    const { run } = await fileStore(BROKEN, "enforce");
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

  it("refuses a promoted field selected through the report", async () => {
    const { run } = await fileStore(BROKEN, "enforce");
    const viaFocus = await run(
      "{ validation { results { edges { node { focus { ... on Doc { title } } } } } } }",
    );
    expect(refusalOf(viaFocus)).toMatchObject({ reason: "violations" });
    const viaFragment = await run(
      "{ ...Docs } fragment Docs on Query { docs { edges { node { uri } } } }",
    );
    expect(refusalOf(viaFragment)).toMatchObject({ reason: "violations" });
    const identity = await run(
      "{ validation { results { edges { node { focus { uri _meta { title } } } } } } }",
    );
    expect(identity.errors).toBeUndefined();
  });

  it("serves again after a reload free of violations, and refuses again after one with", async () => {
    const { store, run, write } = await fileStore(BROKEN, "enforce");
    expect(refusalOf(await run(DOCS))).toBeDefined();
    write(GOOD);
    await store.reload();
    const served = await run(DOCS);
    expect(served.errors).toBeUndefined();
    expect(served.data).toEqual({
      docs: {
        edges: [
          { node: { uri: "http://example.org/d1", title: "One" } },
          { node: { uri: "http://example.org/d2", title: "Two" } },
        ],
      },
    });
    write(BROKEN);
    await store.reload();
    expect(refusalOf(await run(DOCS))).toMatchObject({ reason: "violations" });
  });

  it("never refuses for warnings", async () => {
    const { store, run } = await fileStore(GOOD, "enforce");
    expect(store.validation?.results.length).toBeGreaterThan(0);
    const api = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
    expect(await storeRefusal(store, api.schema)).toBeUndefined();
    expect((await run(DOCS)).errors).toBeUndefined();
  });

  it("refuses a run that could not complete, with its reason", async () => {
    const { run } = await fileStore(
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

  it("refuses a schema compiled for an enforcing store over one that does not validate", async () => {
    const enforcing = await createStore({
      sources: [{ content: GOOD, graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
    });
    const artifact = serializeExtraction(
      (await compile(enforcing)).extraction,
      "0",
    );
    enforcing.dispose();
    const off = await createStore({ sources: [{ content: GOOD }] });
    cleanups.push(() => off.dispose());
    const result = compileFromExtraction(artifact);
    const refused = (await executeLocal({
      schema: result.schema,
      source: DOCS,
      contextValue: result.createContext(off),
    })) as ExecutionResult;
    expect(refusalOf(refused)).toMatchObject({ reason: "unvalidated" });
  });

  it("names a reload in progress as its own reason", async () => {
    const store = {
      validation: undefined,
      validationMode: "enforce",
    } as unknown as Store;
    expect(await storeRefusal(store, new GraphQLSchema({}))).toMatchObject({
      reason: "validating",
    });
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
    const { schema } = await compile(store);
    expect((await storeRefusal(store, schema))?.message).toContain(
      "the first on <http://example.org/d1>: Not a missing thing. Query",
    );
  });
});

describe("a store whose schema changed under a running server", () => {
  it("refuses operations on the old schema until the new one serves them", async () => {
    const { store, api, run, write } = await fileStore(GOOD, "enforce");
    const first = api.schema;
    write(
      GOOD.replace(
        "ex:note a owl:DatatypeProperty",
        "ex:extra a owl:DatatypeProperty ; rdfs:domain ex:Doc .\nex:note a owl:DatatypeProperty",
      ),
    );
    await store.reload();
    expect(refusalOf(await run(DOCS, first))).toMatchObject({
      reason: "schema-changed",
    });
    const current = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
    expect((await run(DOCS, current.schema)).errors).toBeUndefined();
    // A reload that compiles to the same SDL keeps the old schema serving.
    await store.reload();
    expect((await run(DOCS, current.schema)).errors).toBeUndefined();
  });

  it("refuses an operation the store reloaded under", async () => {
    const { store, api } = await fileStore(GOOD, "enforce");
    const context = api.createContext(store);
    const realLoad = context.entityLoader.loadMany.bind(context.entityLoader);
    // Reload while the operation waits for its entities.
    context.entityLoader.loadMany = async (keys) => {
      await store.reload();
      return realLoad(keys);
    };
    const result = (await executeLocal({
      schema: api.schema,
      source: DOCS,
      contextValue: context,
    })) as ExecutionResult;
    expect(refusalOf(result)).toMatchObject({ reason: "reloaded" });
  });

  it("drains @defer before it answers, so the payloads arrive as one result", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-graphql-enforce-defer-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const store = await createStore({
      sources: [{ content: GOOD, graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
      plugins: [createSchemaPlugin({ incremental: true })],
    });
    cleanups.push(() => store.dispose());
    const api = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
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

describe("a store that stops conforming while it serves", () => {
  it("never answers a promoted field as null while it reloads under load", async () => {
    const { store, api, write } = await fileStore(GOOD, "enforce");
    const handler = createGraphQLHandler(api.schema, {
      context: () => api.createContext(store),
    });
    const ask = async (): Promise<ExecutionResult> => {
      const response = await handler(
        new Request("http://localhost/graphql", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: DOCS }),
        }),
      );
      return (await response.json()) as ExecutionResult;
    };
    const answers: ExecutionResult[] = [];
    let reloading = true;
    const traffic = (async () => {
      while (reloading) {
        answers.push(...(await Promise.all([ask(), ask(), ask(), ask()])));
      }
    })();
    for (let round = 0; round < 6; round++) {
      write(round % 2 === 0 ? BROKEN : GOOD);
      await store.reload();
      answers.push(await ask());
    }
    reloading = false;
    await traffic;
    const served = answers.filter((answer) => answer.data !== undefined);
    const refused = answers.filter((answer) => answer.data === undefined);
    // Every answer is either the whole data, with every title, or one refusal.
    for (const answer of served) {
      expect(answer.errors).toBeUndefined();
      const edges = (
        answer.data as { docs: { edges: { node: { title: unknown } }[] } }
      ).docs.edges;
      expect(edges.map((edge) => edge.node.title)).toEqual(["One", "Two"]);
    }
    for (const answer of refused) {
      expect(answer.errors).toHaveLength(1);
      expect(answer.errors?.[0]?.extensions?.code).toBe(STORE_NOT_CONFORMING);
    }
    // Both kinds happened: the last reload left the store conforming.
    expect(served.length).toBeGreaterThan(0);
    expect(refused.length).toBeGreaterThan(0);
  }, 60_000);
});
