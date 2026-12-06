// =============================================================================
// A reload that lands anywhere inside an operation: before each store call
// of several queries in turn, on the raw path (graphql-js execute) and
// through executeLocal, over a store that enforces its shapes. Every answer
// is complete data from one graph, or the refusal; never a silent partial
// answer mixing two graphs.
// =============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore, DEFINITIONS_GRAPH, type Store } from "@canonical/ke";
import { type ExecutionResult, execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import createSchemaPlugin from "../../lib/createSchemaPlugin.js";
import { executeLocal } from "../../lib/execution/index.js";
import type { SchemaPluginApi } from "../../lib/index.js";

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
ex:Thing a owl:Class . ex:Owner a owl:Class .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Owner .
ex:oname a owl:DatatypeProperty ; rdfs:domain ex:Owner ; rdfs:range xsd:string .
ex:S a sh:NodeShape ; sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:nodeKind sh:IRI ; sh:class ex:Owner ] .
ex:O a sh:NodeShape ; sh:targetClass ex:Owner ;
  sh:property [ sh:path ex:oname ; sh:minCount 1 ; sh:datatype xsd:string ] .
`;

/** A valid graph whose owner changes with `k`, so two graphs never mix unseen. */
const graph = (k: number) => `${HEAD}
ex:t a ex:Thing ; ex:owner ex:o${k} .
ex:u a ex:Thing ; ex:owner ex:o${k} .
ex:o${k} a ex:Owner ; ex:oname "o${k}" .`;

const QUERIES = [
  '{ thing(uri: "http://example.org/t") { uri owner { uri oname } } }',
  "{ things { edges { node { uri owner { uri oname } } } } }",
  '{ node(id: "http://example.org/u") { ... on Thing { owner { uri oname } } } }',
];

/** Every owner an answer names, as [uri, oname]. */
const ownersOf = (value: unknown): [string, string][] => {
  if (value === null || typeof value !== "object") return [];
  const record = value as Record<string, unknown>;
  const own =
    "owner" in record && record.owner && typeof record.owner === "object"
      ? [
          [
            (record.owner as { uri: string }).uri,
            (record.owner as { oname: string }).oname,
          ] as [string, string],
        ]
      : [];
  return [...own, ...Object.values(record).flatMap(ownersOf)];
};

/** Complete data from one graph, or nothing but the refusal. */
const expectWholeOrRefused = (answer: ExecutionResult) => {
  if (answer.errors && answer.errors.length > 0) {
    for (const error of answer.errors) {
      expect(error.extensions?.code).toBe("STORE_NOT_CONFORMING");
    }
    return "refused";
  }
  const owners = ownersOf(answer.data);
  expect(owners.length).toBeGreaterThan(0);
  // Every owner named is whole (its name is its own) and all are one owner.
  for (const [uri, oname] of owners) {
    expect(uri.endsWith(`/${oname}`)).toBe(true);
  }
  expect(new Set(owners.map(([uri]) => uri)).size).toBe(1);
  return "served";
};

describe("a reload inside an operation", () => {
  it("answers from one graph or refuses, never a silent partial answer", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-graphql-interleaving-"));
    const file = join(dir, "graph.ttl");
    let k = 0;
    writeFileSync(file, graph(k));
    const store = await createStore({
      sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
      plugins: [createSchemaPlugin({ loaderCache: "process" })],
    });
    const api = store.api<SchemaPluginApi>("ke-graphql") as SchemaPluginApi;
    const outcomes = { served: 0, refused: 0 };
    try {
      for (const source of QUERIES) {
        for (const path of ["raw", "executeLocal"] as const) {
          for (let trigger = 1; trigger <= 6; trigger++) {
            k++;
            writeFileSync(file, graph(k));
            let calls = 0;
            let reloading: Promise<void> | undefined;
            // Start a reload just before the trigger-th call to the store.
            const proxy = new Proxy(store, {
              get(target, key) {
                if (key === "query") {
                  return (query: never) => {
                    calls++;
                    if (calls === trigger) {
                      reloading = target.reload({ force: true });
                    }
                    return target.query(query);
                  };
                }
                const value = Reflect.get(target, key, target);
                return typeof value === "function" ? value.bind(target) : value;
              },
            }) as Store;
            const contextValue = api.createContext(proxy);
            const answer = (
              path === "raw"
                ? await execute({
                    schema: api.schema,
                    document: parse(source),
                    contextValue,
                  })
                : await executeLocal({
                    schema: api.schema,
                    source,
                    contextValue,
                  })
            ) as ExecutionResult;
            await reloading;
            outcomes[expectWholeOrRefused(answer)]++;
          }
        }
      }
    } finally {
      store.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
    // Both outcomes happen: the interleavings reach both sides.
    expect(outcomes.served).toBeGreaterThan(0);
    expect(outcomes.refused).toBeGreaterThan(0);
  }, 120_000);
});
