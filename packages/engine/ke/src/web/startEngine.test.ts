import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createStore from "../lib/createStore.js";
import { sparql } from "../lib/sparql.js";
import { SHACL_PREFIXES } from "../testing/fixtures.js";
import { expectSelect } from "../testing/index.js";

// The engine starts once for a copy of the module, so each test imports a
// copy of its own, and of Oxigraph's build for the web with it. The first
// test holds that a copy imported after a reset has started nothing, Oxigraph
// included. What a start that fails says and leaves is held in
// startEngine.failures.test.ts.

const WASM = readFileSync(
  createRequire(import.meta.url).resolve("oxigraph/web_bg.wasm"),
);
const ADDRESS = "https://example.org/oxigraph.wasm";
const DATA = `${SHACL_PREFIXES}
ex:a a ex:C ; ex:name "A" . ex:b a ex:C .`;
const NAMES = sparql`SELECT ?name WHERE { ?s <http://example.org/name> ?name }`;

const NOT_WASM = new Uint8Array([1, 2, 3]);
/**
 * A valid module that imports a function Oxigraph's JavaScript does not
 * offer. It compiles, so only Oxigraph's own step can reject it, and an
 * Oxigraph already started would not read it.
 */
const OTHER_VERSION = new Uint8Array([
  ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
  ...[0x01, 0x04, 0x01, 0x60, 0x00, 0x00],
  ...[0x02, 0x11, 0x01, 0x0b, ...new TextEncoder().encode("./web_bg.js")],
  ...[0x01, 0x5f, 0x00, 0x00],
]);
const PAGE = "<!doctype html><title>Not found</title>";

/** Import a copy of `startEngine()` that has started nothing. */
const importStartEngine = async () =>
  (await import("./startEngine.js")).default;

/** Make `fetch` answer with a body, served as a type and with a status. */
const answerWith = (
  body: string | Uint8Array<ArrayBuffer>,
  type: string,
  status = 200,
) => {
  const fetchMock = vi.fn(
    async (_input: string | URL | Request) =>
      new Response(body, { status, headers: { "Content-Type": type } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("startEngine", () => {
  it("has started nothing in a copy imported after the modules are reset", async () => {
    const startEngine = await importStartEngine();
    await startEngine(WASM);
    vi.resetModules();

    const copy = await importStartEngine();
    const error = await copy(OTHER_VERSION).catch((cause: Error) => cause);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).cause).toBeInstanceOf(WebAssembly.LinkError);
  });

  it("gives an engine that queries, validates and serializes", async () => {
    const startEngine = await importStartEngine();

    const engine = await startEngine(WASM);

    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(expectSelect(await store.query(NAMES)).bindings).toEqual([
      { name: "A" },
    ]);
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

  it("starts from a compiled module", async () => {
    const startEngine = await importStartEngine();

    const engine = await startEngine(new WebAssembly.Module(WASM));

    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(store.size).toBe(3);
  });

  it.each([
    ["a string", ADDRESS],
    ["a URL", new URL(ADDRESS)],
    ["a Request", new Request(ADDRESS)],
  ])(
    "fetches the address given as %s, and compiles the answer while it arrives",
    async (_kind, input) => {
      const fetchMock = answerWith(WASM, "application/wasm");
      const streaming = vi.spyOn(WebAssembly, "compileStreaming");
      const whole = vi.spyOn(WebAssembly, "compile");
      const startEngine = await importStartEngine();

      const engine = await startEngine(input);

      expect(fetchMock).toHaveBeenCalledExactlyOnceWith(input);
      expect(streaming).toHaveBeenCalledOnce();
      expect(whole).not.toHaveBeenCalled();
      const store = await createStore({ engine, sources: [{ content: DATA }] });
      expect(store.size).toBe(3);
    },
  );

  it("reads the whole of an answer of another type before it compiles it", async () => {
    answerWith(WASM, "application/octet-stream");
    const streaming = vi.spyOn(WebAssembly, "compileStreaming");
    const startEngine = await importStartEngine();

    const engine = await startEngine(ADDRESS);

    expect(streaming).not.toHaveBeenCalled();
    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(store.size).toBe(3);
  });

  it("reads the whole of an answer where the platform compiles no stream", async () => {
    answerWith(WASM, "application/wasm");
    vi.stubGlobal(
      "WebAssembly",
      Object.create(WebAssembly, { compileStreaming: { value: undefined } }),
    );
    const startEngine = await importStartEngine();

    const engine = await startEngine(ADDRESS);

    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(store.size).toBe(3);
  });

  it("hands the platform the bytes of a view where they are, and only those", async () => {
    const padded = new Uint8Array(WASM.length + 16);
    padded.set(WASM, 8);
    const whole = vi.spyOn(WebAssembly, "compile");
    const startEngine = await importStartEngine();

    const engine = await startEngine(
      new DataView(padded.buffer, 8, WASM.length),
    );

    const compiled = whole.mock.calls[0]?.[0] as Uint8Array;
    expect(compiled.buffer).toBe(padded.buffer);
    expect(compiled.byteLength).toBe(WASM.length);
    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(store.size).toBe(3);
  });

  it("starts from an ArrayBuffer", async () => {
    const startEngine = await importStartEngine();

    const engine = await startEngine(new Uint8Array(WASM).buffer);

    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(store.size).toBe(3);
  });

  it.each([
    ["an ArrayBuffer", "(bytes) => new Uint8Array(bytes).buffer", ArrayBuffer],
    [
      "a compiled module",
      "(bytes) => new WebAssembly.Module(bytes)",
      WebAssembly.Module,
    ],
  ])(
    "starts from %s made in another context, which is no instance of the class of this one",
    async (_kind, make, Class) => {
      const input = runInNewContext(make)(new Uint8Array(WASM));
      const startEngine = await importStartEngine();

      const engine = await startEngine(input);

      expect(input).not.toBeInstanceOf(Class);
      const store = await createStore({ engine, sources: [{ content: DATA }] });
      expect(store.size).toBe(3);
    },
  );

  it("shares a start that is not finished, without reading the later argument", async () => {
    const fetchMock = answerWith(WASM, "application/wasm");
    const startEngine = await importStartEngine();

    const first = startEngine(WASM);
    const second = startEngine(ADDRESS);

    const engine = await first;
    const store = await createStore({ engine, sources: [{ content: DATA }] });
    expect(await second).toBe(engine);
    expect(fetchMock).not.toHaveBeenCalled();
    // A second start that finished now would replace the memory this store
    // lives in.
    expect(expectSelect(await store.query(NAMES)).bindings).toEqual([
      { name: "A" },
    ]);
  });

  it("gives the engine already started, whatever it is called with", async () => {
    const fetchMock = answerWith(PAGE, "text/html", 404);
    const startEngine = await importStartEngine();
    const engine = await startEngine(WASM);

    expect(await startEngine(NOT_WASM)).toBe(engine);
    expect(await startEngine(ADDRESS)).toBe(engine);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects with one error for every caller that shares a start that fails", async () => {
    const startEngine = await importStartEngine();

    const [first, second] = await Promise.all(
      [startEngine(NOT_WASM), startEngine(WASM)].map((shared) =>
        shared.catch((error: unknown) => error),
      ),
    );

    expect(first).toBeInstanceOf(Error);
    expect(second).toBe(first);
  });
});
