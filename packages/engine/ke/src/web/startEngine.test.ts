import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import createStore from "../lib/createStore.js";
import { sparql } from "../lib/sparql.js";
import type { Engine } from "../lib/types.js";
import { SHACL_PREFIXES } from "../testing/fixtures.js";
import { expectSelect } from "../testing/index.js";
import startEngine from "./startEngine.js";

// The engine starts once in a process, so these tests run in the order they
// are written: a start that fails, the start itself, then what follows it.

const WASM = readFileSync(
  createRequire(import.meta.url).resolve("oxigraph/web_bg.wasm"),
);
const DATA = `${SHACL_PREFIXES}
ex:a a ex:C ; ex:name "A" . ex:b a ex:C .`;
const NAMES = sparql`SELECT ?name WHERE { ?s <http://example.org/name> ?name }`;

/** An answer that serves the engine's WebAssembly after a while. */
const answerLater = async (): Promise<Response> => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return new Response(WASM, {
    headers: { "Content-Type": "application/wasm" },
  });
};

let engine: Engine;

describe("startEngine", () => {
  it("rejects for every caller that shares a start that fails", async () => {
    const starts = await Promise.allSettled([
      startEngine(new Uint8Array([1, 2, 3])),
      startEngine(WASM),
    ]);

    expect(starts.map(({ status }) => status)).toEqual([
      "rejected",
      "rejected",
    ]);
  });

  it("starts after a failure, and shares a start that is not finished", async () => {
    const first = startEngine(WASM);
    const second = startEngine(answerLater());

    engine = await first;
    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(await second).toBe(engine);
    // A second start would have replaced the memory this store lives in.
    expect(expectSelect(await store.query(NAMES)).bindings).toEqual([
      { name: "A" },
    ]);
  });

  it("gives the engine already started, whatever it is called with", async () => {
    expect(await startEngine(new Uint8Array([1, 2, 3]))).toBe(engine);
    expect(await startEngine("https://example.org/missing.wasm")).toBe(engine);
  });

  it("gives an engine that validates and serializes", async () => {
    const store = await createStore({ engine, sources: [{ content: DATA }] });

    const report = await store.validate({
      shapes: [
        {
          content: `${SHACL_PREFIXES}
ex:S a sh:NodeShape ; sh:targetClass ex:C ; sh:property [ sh:path ex:name ; sh:minCount 1 ] .`,
        },
      ],
    });
    expect(report.results.map(({ focus }) => focus.value)).toEqual([
      "http://example.org/b",
    ]);
    const copy = await createStore({
      engine,
      sources: [{ content: store.serialize(), format: "nquads" }],
    });
    expect(copy.size).toBe(3);
  });
});
