import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import createTestStore from "../testing/createTestStore.js";
import {
  MINIMAL_TTL,
  ORGANIZATIONS_TTL,
  PEOPLE_TTL,
} from "../testing/fixtures.js";
import { expectAsk, expectConstruct, expectSelect } from "../testing/index.js";
import { registerMatchers } from "../testing/registerMatchers.js";
import type { TestStoreResult } from "../testing/types.js";
import { DEFINITIONS_GRAPH } from "./constants.js";
import createStore from "./createStore.js";
import definePlugin from "./definePlugin.js";
import { sparql } from "./sparql.js";
import type { PluginContext, QueryResult } from "./types.js";

registerMatchers();

describe("Store creation", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("creates a store from a TTL source", async () => {
    testResult = await createTestStore();
    const { store } = testResult;
    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
    );
    expect(result.type).toBe("select");
    const selectResult = expectSelect(result);
    expect(selectResult.bindings.length).toBeGreaterThan(0);
  });

  it("creates a store from multiple TTL sources", async () => {
    testResult = await createTestStore({
      ttl: [PEOPLE_TTL, ORGANIZATIONS_TTL],
    });
    const { store } = testResult;
    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s a <http://schema.org/Organization> ; <http://schema.org/name> ?name }`,
    );
    expect(result.type).toBe("select");
    const selectResult = expectSelect(result);
    expect(selectResult.bindings.length).toBe(2);
  });

  it("creates a store from inline sources without touching the filesystem", async () => {
    const store = await createStore({
      sources: [
        { content: '<http://example.org/a> <http://example.org/p> "one" .' },
        {
          content:
            "<http://example.org/b> <http://example.org/p> <http://example.org/a> .",
          format: "ntriples",
          path: "bundle:data",
          graph: "urn:test:inline",
        },
      ],
    });
    const result = await store.query(
      sparql`SELECT ?s ?o WHERE { ?s <http://example.org/p> ?o }`,
    );
    expect(result.type).toBe("select");
    expect(expectSelect(result).bindings.length).toBe(2);
    store.dispose();
  });

  it("passes inline sources to onLoad with their label", async () => {
    const seen: string[] = [];
    const plugin = definePlugin({
      name: "spy",
      onLoad(source) {
        seen.push(source.path);
      },
    });
    const store = await createStore({
      sources: [
        { content: '<http://example.org/a> <http://example.org/p> "x" .' },
        {
          content: '<http://example.org/b> <http://example.org/p> "y" .',
          path: "named",
        },
      ],
      plugins: [plugin],
    });
    expect(seen).toEqual(["inline:0", "named"]);
    store.dispose();
  });

  it("creates a store with minimal TTL", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL });
    const { store } = testResult;
    const result = await store.query(
      sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
    );
    expect(result.type).toBe("ask");
    const askResult = expectAsk(result);
    expect(askResult.result).toBe(true);
  });
});

describe("SPARQL query execution", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("executes a SELECT query and returns bindings", async () => {
    testResult = await createTestStore();
    const { store } = testResult;
    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name } ORDER BY ?name`,
    );
    expect(result.type).toBe("select");
    const selectResult = expectSelect(result);
    expect(selectResult.variables).toContain("name");
    expect(selectResult.bindings.length).toBe(3);
    expect(selectResult.bindings.map((b) => b.name)).toContain("Alice");
    expect(selectResult.bindings.map((b) => b.name)).toContain("Bob");
    expect(selectResult.bindings.map((b) => b.name)).toContain("Charlie");
  });

  it("executes a CONSTRUCT query and returns triples", async () => {
    testResult = await createTestStore();
    const { store } = testResult;
    const result = await store.query(
      sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
    );
    expect(result.type).toBe("construct");
    const constructResult = expectConstruct(result);
    expect(constructResult.triples.length).toBeGreaterThan(0);
    expect(constructResult).toContainTriple({
      predicate: "http://schema.org/name",
      object: "Alice",
    });
  });

  it("executes an ASK query and returns boolean", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const trueResult = await store.query(
      sparql`ASK { ?s <http://schema.org/name> "Alice" }`,
    );
    expect(trueResult.type).toBe("ask");
    expect(expectAsk(trueResult).result).toBe(true);

    const falseResult = await store.query(
      sparql`ASK { ?s <http://schema.org/name> "NonExistent" }`,
    );
    expect(falseResult.type).toBe("ask");
    expect(expectAsk(falseResult).result).toBe(false);
  });

  it("preserves term kinds, datatypes, and language tags in termBindings", async () => {
    testResult = await createTestStore({
      ttl: `
        @prefix ex: <http://example.org/> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        ex:thing ex:label "Tagged"@en ;
                 ex:count "42"^^xsd:integer ;
                 ex:plain "plain" ;
                 ex:ref ex:other ;
                 ex:part [ ex:plain "embedded" ] .
      `,
    });
    const { store } = testResult;
    const result = expectSelect(
      await store.query(
        sparql`SELECT ?p ?o WHERE { <http://example.org/thing> ?p ?o }`,
      ),
    );

    expect(result.termBindings.length).toBe(result.bindings.length);
    const objects = result.termBindings.map((b) => b.o);
    expect(objects).toContainEqual({
      termType: "Literal",
      value: "Tagged",
      language: "en",
    });
    expect(objects).toContainEqual({
      termType: "Literal",
      value: "42",
      datatype: "http://www.w3.org/2001/XMLSchema#integer",
    });
    // plain xsd:string literal: datatype omitted
    expect(objects).toContainEqual({ termType: "Literal", value: "plain" });
    expect(objects).toContainEqual({
      termType: "NamedNode",
      value: "http://example.org/other",
    });
    const blank = objects.find((t) => t.termType === "BlankNode");
    expect(blank).toBeDefined();
    // bare label, no "_:" prefix in the term-preserving form
    expect(blank?.value.startsWith("_:")).toBe(false);
  });

  it("preserves base direction on RDF 1.2 directional literals", async () => {
    testResult = await createTestStore({
      ttl: `
        @prefix ex: <http://example.org/> .
        ex:thing ex:greeting "hello"@en--ltr .
      `,
    });
    const { store } = testResult;
    const result = expectSelect(
      await store.query(
        sparql`SELECT ?o WHERE { <http://example.org/thing> <http://example.org/greeting> ?o }`,
      ),
    );
    // language + direction kept; the implied rdf:dirLangString datatype omitted.
    expect(result.termBindings[0]?.o).toEqual({
      termType: "Literal",
      value: "hello",
      language: "en",
      direction: "ltr",
    });
  });

  it("preserves terms in CONSTRUCT quads alongside stringified triples", async () => {
    testResult = await createTestStore({
      ttl: `
        @prefix ex: <http://example.org/> .
        ex:s ex:p "lit" ; ex:q ex:o .
      `,
    });
    const { store } = testResult;
    const result = expectConstruct(
      await store.query(sparql`CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }`),
    );

    expect(result.quads.length).toBe(result.triples.length);
    for (const quad of result.quads) {
      expect(quad.subject.termType).toBe("NamedNode");
      expect(quad.predicate.termType).toBe("NamedNode");
    }
    const objectKinds = result.quads.map((q) => q.object.termType).sort();
    expect(objectKinds).toEqual(["Literal", "NamedNode"]);
  });
});

describe("Cache", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("creates a cache file on first load", async () => {
    testResult = await createTestStore({ cache: true });
    const { tmpDir } = testResult;
    const cachePath = join(tmpDir, ".cache.nq");
    expect(existsSync(cachePath)).toBe(true);
  });

  it("loads from cache on second creation", async () => {
    // First: create store with cache
    testResult = await createTestStore({ cache: true });
    const { tmpDir, store: store1 } = testResult;

    // Verify first store works
    const result1 = await store1.query(
      sparql`ASK { ?s <http://schema.org/name> "Alice" }`,
    );
    expect(expectAsk(result1).result).toBe(true);

    // Dispose first store
    store1.dispose();

    // Second: create store from same cache
    const cachePath = join(tmpDir, ".cache.nq");
    const store2 = await createStore({
      sources: [], // No sources — should load from cache
      cache: cachePath,
    });

    const result2 = await store2.query(
      sparql`ASK { ?s <http://schema.org/name> "Alice" }`,
    );
    expect(expectAsk(result2).result).toBe(true);

    store2.dispose();
  });
});

describe("Plugin hooks", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("calls onLoad for each source", async () => {
    const loadedSources: string[] = [];
    const plugin = definePlugin({
      name: "load-tracker",
      onLoad(source, _ctx) {
        loadedSources.push(source.path);
      },
    });

    testResult = await createTestStore({
      ttl: [PEOPLE_TTL, ORGANIZATIONS_TTL],
      plugins: [plugin],
    });

    expect(loadedSources.length).toBe(2);
  });

  it("calls onQuery and allows query modification", async () => {
    const plugin = definePlugin({
      name: "query-modifier",
      onQuery(queryStr) {
        // Add a LIMIT clause to all queries
        if (!queryStr.includes("LIMIT")) {
          return `${queryStr} LIMIT 1`;
        }
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;

    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
    );
    expect(result.type).toBe("select");
    expect(expectSelect(result).bindings.length).toBe(1);
  });

  it("handles onResult that returns undefined", async () => {
    const plugin = definePlugin({
      name: "noop-result",
      onResult() {
        // Return undefined - don't modify the result
        return undefined;
      },
    });
    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;
    const result = await store.query(sparql`ASK { ?s ?p ?o }`);
    expect(result.type).toBe("ask");
  });

  it("calls onResult and allows result modification", async () => {
    const plugin = definePlugin({
      name: "result-modifier",
      onResult(result) {
        if (result.type === "select") {
          return {
            ...result,
            bindings: result.bindings.map((b) => ({
              ...b,
              modified: "true",
            })),
          };
        }
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;

    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
    );
    expect(result.type).toBe("select");
    const selectResult = expectSelect(result);
    for (const binding of selectResult.bindings) {
      expect(binding.modified).toBe("true");
    }
  });
});

describe("Prefix expansion", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("expands registered prefixes in queries", async () => {
    testResult = await createTestStore({
      prefixes: {
        schema: "http://schema.org/",
      },
    });
    const { store } = testResult;

    const result = await store.query(
      sparql`SELECT ?name WHERE { ?s schema:name ?name }`,
    );
    expect(result.type).toBe("select");
    expect(expectSelect(result).bindings.length).toBeGreaterThan(0);
  });

  it("reports its quad count without a query", async () => {
    // `size` exists so consumers need not run `SELECT (COUNT(*))` to learn
    // something the store already tracks. Asserted against the union-graph
    // count that WAS the idiom, so the two cannot drift apart unnoticed.
    testResult = await createTestStore({
      prefixes: { ex: "http://example.org/" },
    });
    const { store } = testResult;

    const counted = expectSelect(
      await store.query("SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }" as never),
    );

    expect(store.size).toBe(Number(counted.bindings.at(0)?.n));
    expect(store.size).toBeGreaterThan(0);
  });

  it("exposes registered prefixes as readonly", async () => {
    testResult = await createTestStore({
      prefixes: {
        schema: "http://schema.org/",
        ex: "http://example.org/",
      },
    });
    const { store } = testResult;

    expect(store.prefixes.schema).toBe("http://schema.org/");
    expect(store.prefixes.ex).toBe("http://example.org/");
  });
});

describe("Reload", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("reloads the store from sources", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL });
    const { store, tmpDir } = testResult;

    // Verify initial data
    const before = await store.query(
      sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
    );
    expect(expectAsk(before).result).toBe(true);

    // Modify the source file
    const filePath = join(tmpDir, "test-0.ttl");
    writeFileSync(
      filePath,
      `@prefix ex: <http://example.org/> . ex:newSubject ex:newPredicate "newObject" .`,
      "utf-8",
    );

    // Reload
    await store.reload({ force: true });

    // Verify new data
    const after = await store.query(
      sparql`ASK { <http://example.org/newSubject> <http://example.org/newPredicate> "newObject" }`,
    );
    expect(expectAsk(after).result).toBe(true);
  });
});

describe("Plugin lifecycle — onReady", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("calls onReady with a working PluginContext after sources are loaded", async () => {
    let readyCount = 0;
    const plugin = definePlugin({
      name: "ready-tracker",
      async onReady(ctx) {
        // Plugin can query the fully loaded store
        const result = await ctx.query(
          sparql`ASK { ?s <http://schema.org/name> "Alice" }`,
        );
        expect(result.type).toBe("ask");
        expect(expectAsk(result).result).toBe(true);
        readyCount++;
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    expect(readyCount).toBe(1);
  });

  it("can inject triples via ctx.update() in onReady", async () => {
    const plugin = definePlugin({
      name: "injector",
      onReady(ctx) {
        ctx.update(`
          INSERT DATA {
            <http://example.org/injected> <http://example.org/by> "plugin" .
          }
        `);
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;

    const result = await store.query(
      sparql`ASK { <http://example.org/injected> <http://example.org/by> "plugin" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });

  it("can inject triples via ctx.load() in onReady", async () => {
    const plugin = definePlugin({
      name: "loader",
      onReady(ctx) {
        ctx.load(
          `@prefix ex: <http://example.org/> . ex:loaded ex:via "ctx.load" .`,
          { graph: "urn:test:injected" },
        );
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;

    const result = await store.query(
      sparql`ASK { <http://example.org/loaded> <http://example.org/via> "ctx.load" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });
});

describe("Plugin lifecycle — onReload", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("calls onReload after store.reload()", async () => {
    let reloadCount = 0;
    const plugin = definePlugin({
      name: "reload-tracker",
      onReload(_ctx) {
        reloadCount++;
      },
    });

    testResult = await createTestStore({
      ttl: MINIMAL_TTL,
      plugins: [plugin],
    });
    expect(reloadCount).toBe(0);

    await testResult.store.reload({ force: true });
    expect(reloadCount).toBe(1);

    await testResult.store.reload({ force: true });
    expect(reloadCount).toBe(2);
  });
});

describe("Plugin lifecycle — onDispose", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("calls onDispose when the store is disposed", async () => {
    let disposed = false;
    const plugin = definePlugin({
      name: "dispose-tracker",
      onDispose() {
        disposed = true;
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    expect(disposed).toBe(false);

    testResult.store.dispose();
    expect(disposed).toBe(true);
  });

  it("runs onDispose in reverse plugin order (LIFO)", async () => {
    const order: string[] = [];

    const pluginA = definePlugin({
      name: "a",
      onDispose() {
        order.push("a");
      },
    });

    const pluginB = definePlugin({
      name: "b",
      onDispose() {
        order.push("b");
      },
    });

    testResult = await createTestStore({ plugins: [pluginA, pluginB] });
    testResult.store.dispose();

    expect(order).toEqual(["b", "a"]);
  });
});

describe("Plugin API — store.api()", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("returns the API exposed by onReady", async () => {
    interface CountApi {
      getTotal(): number;
    }

    const plugin = definePlugin<CountApi>({
      name: "counter",
      async onReady(ctx) {
        const result = expectSelect(
          await ctx.query(
            sparql`SELECT (COUNT(*) AS ?count) WHERE { ?s ?p ?o }`,
          ),
        );
        const binding = result.bindings[0] as (typeof result.bindings)[number];
        const total = Number.parseInt(binding.count ?? "0", 10);
        return { getTotal: () => total };
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const api = testResult.store.api<CountApi>("counter");

    expect(api).toBeDefined();
    expect(api?.getTotal()).toBeGreaterThan(0);
  });

  it("refreshes the API after reload", async () => {
    let callCount = 0;
    interface MyApi {
      getCallCount(): number;
    }

    const plugin = definePlugin<MyApi>({
      name: "call-counter",
      onReady(_ctx) {
        callCount++;
        const snapshot = callCount;
        return { getCallCount: () => snapshot };
      },
      onReload(_ctx) {
        callCount++;
        const snapshot = callCount;
        return { getCallCount: () => snapshot };
      },
    });

    testResult = await createTestStore({
      ttl: MINIMAL_TTL,
      plugins: [plugin],
    });

    expect(testResult.store.api<MyApi>("call-counter")?.getCallCount()).toBe(1);

    await testResult.store.reload({ force: true });

    expect(testResult.store.api<MyApi>("call-counter")?.getCallCount()).toBe(2);
  });

  it("returns undefined for unknown plugin names", async () => {
    testResult = await createTestStore();
    expect(testResult.store.api("nonexistent")).toBeUndefined();
  });

  it("backward compat: plugins without new hooks still work", async () => {
    const queries: string[] = [];
    const plugin = definePlugin({
      name: "legacy",
      onQuery(queryStr) {
        queries.push(queryStr);
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    await testResult.store.query(sparql`ASK { ?s ?p ?o }`);

    expect(queries.length).toBe(1);
    expect(testResult.store.api("legacy")).toBeUndefined();
  });
});

// =============================================================================
// inferFormat — format detection by file extension
// =============================================================================

describe("inferFormat — file extension detection", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("infers ntriples format from .nt extension", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-format-"));
    const ntFile = join(tmpDir, "data.nt");
    writeFileSync(
      ntFile,
      '<http://example.org/s> <http://example.org/p> "ntriples" .\n',
      "utf-8",
    );

    try {
      const store = await createStore({
        sources: [ntFile],
      });

      const result = await store.query(
        sparql`ASK { <http://example.org/s> <http://example.org/p> "ntriples" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("infers rdfxml format from .rdf extension", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-format-"));
    const rdfFile = join(tmpDir, "data.rdf");
    writeFileSync(
      rdfFile,
      `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
         xmlns:ex="http://example.org/">
  <rdf:Description rdf:about="http://example.org/s">
    <ex:p>rdfxml</ex:p>
  </rdf:Description>
</rdf:RDF>`,
      "utf-8",
    );

    try {
      const store = await createStore({
        sources: [rdfFile],
      });

      const result = await store.query(
        sparql`ASK { <http://example.org/s> <http://example.org/p> "rdfxml" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// =============================================================================
// termToString — BlankNode and default cases
// =============================================================================

describe("termToString — BlankNode handling", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("returns _: prefixed string for blank nodes", async () => {
    testResult = await createTestStore({
      ttl: `@prefix ex: <http://example.org/> . [] ex:name "anon" .`,
    });
    const { store } = testResult;

    const result = await store.query(
      sparql`SELECT ?s WHERE { ?s <http://example.org/name> "anon" }`,
    );
    expect(result.type).toBe("select");
    const selectResult = expectSelect(result);
    expect(selectResult.bindings[0].s).toMatch(/^_:/);
  });
});

// =============================================================================
// Cache edge cases
// =============================================================================

describe("Cache edge cases", () => {
  it("handles corrupted cache file gracefully", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, ".cache.nq");

    // Write corrupted cache
    writeFileSync(cachePath, "NOT VALID NQUADS <<<>>>", "utf-8");

    try {
      const store = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });

      // Should still work — falls back to loading from sources
      const result = await store.query(
        sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("creates parent directories for cache", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, "deep", "nested", "dir", ".cache.nq");

    try {
      const store = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });

      expect(existsSync(cachePath)).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("writes a checksum sidecar matching the cache contents", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, ".cache.nq");

    try {
      const store = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });
      store.dispose();

      const data = readFileSync(cachePath, "utf-8");
      const digest = createHash("sha256").update(data).digest("hex");
      const sidecar = readFileSync(`${cachePath}.sha256`, "utf-8").trim();
      expect(sidecar).toBe(digest);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("boots despite a failed sidecar write", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, ".cache.nq");

    // A directory at the sidecar path makes its write fail.
    mkdirSync(`${cachePath}.sha256`);

    try {
      const store = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });
      const result = await store.query(
        sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      expect(existsSync(cachePath)).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("loads bytes strict parsing rejects when the checksum verifies", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const cachePath = join(tmpDir, ".cache.nq");

    // oxigraph 0.5.6 lenient accepts non-absolute IRIs (stored unvalidated);
    // some other error classes still throw.
    const data =
      '<http://example.org/a> <http://example.org/p> "valid" .\n' +
      '<http://example.org/b> <not-absolute> "skipped" .\n';
    writeFileSync(cachePath, data, "utf-8");
    const digest = createHash("sha256").update(data).digest("hex");
    writeFileSync(`${cachePath}.sha256`, digest, "utf-8");

    try {
      const store = await createStore({
        sources: [],
        cache: cachePath,
      });

      const valid = await store.query(
        sparql`ASK { <http://example.org/a> <http://example.org/p> "valid" }`,
      );
      expect(expectAsk(valid).result).toBe(true);
      const unvalidated = await store.query(
        sparql`ASK { <http://example.org/b> ?p "skipped" }`,
      );
      expect(expectAsk(unvalidated).result).toBe(true);
      store.dispose();

      rmSync(`${cachePath}.sha256`, { force: true });
      const strict = await createStore({
        sources: [],
        cache: cachePath,
      });
      const result = await strict.query(
        sparql`ASK { <http://example.org/a> <http://example.org/p> "valid" }`,
      );
      expect(expectAsk(result).result).toBe(false);
      strict.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("rejects unverified bytes that lenient parsing would accept", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const cachePath = join(tmpDir, ".cache.nq");

    const data =
      '<http://example.org/a> <http://example.org/p> "valid" .\n' +
      '<http://example.org/b> <not-absolute> "skipped" .\n';
    writeFileSync(cachePath, data, "utf-8");
    writeFileSync(
      `${cachePath}.sha256`,
      createHash("sha256").update("different bytes").digest("hex"),
      "utf-8",
    );

    try {
      const store = await createStore({
        sources: [],
        cache: cachePath,
      });
      const result = await store.query(
        sparql`ASK { <http://example.org/a> <http://example.org/p> "valid" }`,
      );
      expect(expectAsk(result).result).toBe(false);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("falls back to strict parsing when the checksum does not match", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, ".cache.nq");

    try {
      const store1 = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });
      store1.dispose();

      const appended =
        readFileSync(cachePath, "utf-8") +
        '<http://example.org/extra> <http://example.org/p> "added" .\n';
      writeFileSync(cachePath, appended, "utf-8");

      const store2 = await createStore({
        sources: [],
        cache: cachePath,
      });
      const original = await store2.query(
        sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
      );
      expect(expectAsk(original).result).toBe(true);
      const extra = await store2.query(
        sparql`ASK { <http://example.org/extra> <http://example.org/p> "added" }`,
      );
      expect(expectAsk(extra).result).toBe(true);
      store2.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("loads strictly when no sidecar exists", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-cache-"));
    const ttlFile = join(tmpDir, "data.ttl");
    writeFileSync(ttlFile, MINIMAL_TTL, "utf-8");
    const cachePath = join(tmpDir, ".cache.nq");

    try {
      const store1 = await createStore({
        sources: [ttlFile],
        cache: cachePath,
      });
      store1.dispose();
      rmSync(`${cachePath}.sha256`, { force: true });

      const store2 = await createStore({
        sources: [],
        cache: cachePath,
      });
      const result = await store2.query(
        sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store2.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// =============================================================================
// Reload edge cases
// =============================================================================

describe("Reload edge cases", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("reload without force loads from cache if available", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL, cache: true });
    const { store } = testResult;

    // Reload without force — should try loading from cache
    await store.reload();

    const result = await store.query(
      sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });

  it("onReload plugin can return updated API", async () => {
    interface CountApi {
      getCount(): number;
    }

    let reloadIdx = 0;
    const plugin = definePlugin<CountApi>({
      name: "reload-api",
      onReady() {
        return { getCount: () => 0 };
      },
      onReload() {
        reloadIdx++;
        return { getCount: () => reloadIdx };
      },
    });

    testResult = await createTestStore({
      ttl: MINIMAL_TTL,
      plugins: [plugin],
    });

    expect(testResult.store.api<CountApi>("reload-api")?.getCount()).toBe(0);

    await testResult.store.reload({ force: true });
    expect(testResult.store.api<CountApi>("reload-api")?.getCount()).toBe(1);
  });

  it("reload falls through when cache is corrupted", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL, cache: true });
    const { store, tmpDir } = testResult;

    // Corrupt the cache file
    writeFileSync(join(tmpDir, ".cache.nq"), "CORRUPT DATA <<<", "utf-8");

    // Reload without force — cache load fails, falls through to source loading
    await store.reload();

    const result = await store.query(
      sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });

  it("reload calls onLoad for each source", async () => {
    const loadedPaths: string[] = [];
    const plugin = definePlugin({
      name: "load-on-reload",
      onLoad(source) {
        loadedPaths.push(source.path);
      },
    });

    testResult = await createTestStore({
      ttl: MINIMAL_TTL,
      plugins: [plugin],
    });

    // onLoad was called during initial creation
    expect(loadedPaths.length).toBe(1);

    await testResult.store.reload({ force: true });

    // onLoad called again during reload
    expect(loadedPaths.length).toBe(2);
  });

  it("reload writes cache after plugin hooks", async () => {
    testResult = await createTestStore({
      ttl: MINIMAL_TTL,
      cache: true,
    });
    const { store, tmpDir } = testResult;
    const cachePath = join(tmpDir, ".cache.nq");

    // Force reload
    await store.reload({ force: true });

    // Cache should be re-written
    expect(existsSync(cachePath)).toBe(true);
  });
});

// =============================================================================
// Plugin dispose error handling
// =============================================================================

describe("Plugin dispose error handling", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("swallows errors during onDispose and continues to next plugin", async () => {
    const order: string[] = [];

    const pluginA = definePlugin({
      name: "a",
      onDispose() {
        order.push("a");
      },
    });

    const pluginB = definePlugin({
      name: "b-throws",
      onDispose() {
        throw new Error("dispose failed");
      },
    });

    const pluginC = definePlugin({
      name: "c",
      onDispose() {
        order.push("c");
      },
    });

    testResult = await createTestStore({
      plugins: [pluginA, pluginB, pluginC],
    });
    testResult.store.dispose();

    // LIFO: c first, then b (throws), then a — all should run
    expect(order).toEqual(["c", "a"]);
  });
});

// =============================================================================
// expandPrefixes — empty prefix map
// =============================================================================

describe("Prefix expansion — empty prefix map", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("returns query unchanged when prefix map is empty", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL, prefixes: {} });
    const { store } = testResult;

    const result = await store.query(
      sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });
});

// =============================================================================
// parseRawResult — empty array fallback
// =============================================================================

describe("Query result parsing", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("returns empty select result for SELECT with no matches", async () => {
    testResult = await createTestStore({ ttl: MINIMAL_TTL });
    const { store } = testResult;

    const result = await store.query(
      sparql`SELECT ?x WHERE { <http://nonexistent/> <http://no/> ?x }`,
    );
    expect(result.type).toBe("select");
    expect(expectSelect(result).bindings.length).toBe(0);
    expect(expectSelect(result).termBindings).toEqual([]);
  });
});

// =============================================================================
// Source resolution — glob patterns
// =============================================================================

describe("Source resolution — glob patterns", () => {
  it("resolves glob patterns in source specs", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-glob-"));
    writeFileSync(
      join(tmpDir, "a.ttl"),
      '<http://example.org/a> <http://example.org/type> "A" .',
      "utf-8",
    );
    writeFileSync(
      join(tmpDir, "b.ttl"),
      '<http://example.org/b> <http://example.org/type> "B" .',
      "utf-8",
    );

    try {
      const store = await createStore({
        sources: [{ patterns: ["*.ttl"] }],
        cwd: tmpDir,
      });

      const result = await store.query(
        sparql`SELECT ?x WHERE { ?s <http://example.org/type> ?x } ORDER BY ?x`,
      );
      expect(expectSelect(result).bindings.length).toBe(2);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("silently skips non-existent literal file paths", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-glob-"));
    writeFileSync(join(tmpDir, "exists.ttl"), MINIMAL_TTL, "utf-8");

    try {
      const store = await createStore({
        sources: ["exists.ttl", "nonexistent.ttl"],
        cwd: tmpDir,
      });

      const result = await store.query(
        sparql`ASK { <http://example.org/subject> <http://example.org/predicate> "object" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store.dispose();
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// =============================================================================
// PluginContext.load() — without graph (default graph)
// =============================================================================

// =============================================================================
// Custom matchers coverage
// =============================================================================

describe("Custom matchers", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("toContainTriple passes on matching triple", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectConstruct(
      await store.query(
        sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(result).toContainTriple({ object: "Alice" });
  });

  it("toContainTriple matches with subject specified", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectConstruct(
      await store.query(
        sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    // Find an actual subject from results to match against
    const alice = result.triples.find((t) => t.object === "Alice");
    expect(alice).toBeDefined();
    expect(result).toContainTriple({
      subject: alice?.subject ?? "",
      predicate: "http://schema.org/name",
      object: "Alice",
    });
  });

  it("toContainTriple fails on non-matching triple (negated)", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectConstruct(
      await store.query(
        sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(result).not.toContainTriple({ object: "NonExistent" });
  });

  it("toContainBinding passes on matching binding", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectSelect(
      await store.query(
        sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(result).toContainBinding("name", "Alice");
  });

  it("toContainBinding fails on non-matching binding (negated)", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectSelect(
      await store.query(
        sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(result).not.toContainBinding("name", "NonExistent");
  });

  it("toContainTriple produces failure message when triple is missing", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectConstruct(
      await store.query(
        sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(() =>
      expect(result).toContainTriple({ object: "NonExistent" }),
    ).toThrow("Expected result to contain triple matching");
  });

  it("toContainTriple produces failure message when triple is present (negated)", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectConstruct(
      await store.query(
        sparql`CONSTRUCT { ?s <http://schema.org/name> ?name } WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(() =>
      expect(result).not.toContainTriple({ object: "Alice" }),
    ).toThrow("Expected result not to contain triple matching");
  });

  it("toContainBinding produces failure message when binding is missing", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectSelect(
      await store.query(
        sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(() =>
      expect(result).toContainBinding("name", "NonExistent"),
    ).toThrow("Expected result to contain binding");
  });

  it("toContainBinding produces failure message when binding is present (negated)", async () => {
    testResult = await createTestStore();
    const { store } = testResult;

    const result = expectSelect(
      await store.query(
        sparql`SELECT ?name WHERE { ?s <http://schema.org/name> ?name }`,
      ),
    );

    expect(() => expect(result).not.toContainBinding("name", "Alice")).toThrow(
      "Expected result not to contain binding",
    );
  });
});

describe("PluginContext.load() — default graph", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("loads content into default graph without graph option", async () => {
    const plugin = definePlugin({
      name: "default-loader",
      onReady(ctx) {
        ctx.load(
          `@prefix ex: <http://example.org/> . ex:defaultLoaded ex:via "ctx.load-no-graph" .`,
        );
      },
    });

    testResult = await createTestStore({ plugins: [plugin] });
    const { store } = testResult;

    const result = await store.query(
      sparql`ASK { <http://example.org/defaultLoaded> <http://example.org/via> "ctx.load-no-graph" }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });
});

describe("query result narrowing helpers", () => {
  let testResult: TestStoreResult | undefined;

  afterEach(() => {
    testResult?.cleanup();
    testResult = undefined;
  });

  it("fails loudly when a result is not the expected query form", async () => {
    testResult = await createTestStore();
    const { store } = testResult;
    const select = await store.query(
      sparql`SELECT ?s WHERE { ?s ?p ?o } LIMIT 1`,
    );
    const ask = await store.query(sparql`ASK { ?s ?p ?o }`);

    expect(() => expectAsk(select)).toThrow(
      "expected an ASK result, got select",
    );
    expect(() => expectConstruct(select)).toThrow(
      "expected a CONSTRUCT result, got select",
    );
    expect(() => expectSelect(ask)).toThrow(
      "expected a SELECT result, got ask",
    );
  });
});

describe("Store validation", () => {
  const DATA = `
@prefix ex: <http://example.org/> .
ex:a ex:p 1 . ex:b ex:p "x" .
`;
  const SHAPES = `
@prefix ex: <http://example.org/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:s sh:targetSubjectsOf ex:p ; sh:property [ sh:path ex:p ; sh:datatype xsd:integer ] .
`;

  it("validates against shapes loaded apart from the data", async () => {
    const store = await createStore({ sources: [{ content: DATA }] });
    const report = await store.validate({ shapes: [{ content: SHAPES }] });
    expect(report.conforms).toBe(false);
    expect(report.results.map((result) => result.focus.value)).toEqual([
      "http://example.org/b",
    ]);
    // The shapes did not enter the store.
    expect(store.size).toBe(2);
    store.dispose();
  });

  it("reads shapes from the store itself when none are given", async () => {
    const store = await createStore({
      sources: [{ content: DATA }, { content: SHAPES, graph: "urn:shapes" }],
    });
    expect((await store.validate()).results).toHaveLength(1);
    store.dispose();
  });

  it("validates only the given focus nodes", async () => {
    const store = await createStore({ sources: [{ content: DATA }] });
    const report = await store.validate({
      shapes: [{ content: SHAPES }],
      focus: ["http://example.org/a"],
    });
    expect(report).toMatchObject({ conforms: true, results: [] });
    store.dispose();
  });

  it("runs the compiled queries without plugin query hooks", async () => {
    const store = await createStore({
      sources: [{ content: DATA }],
      plugins: [
        definePlugin({ name: "limit", onQuery: (query) => `${query} LIMIT 0` }),
      ],
    });
    expect(
      (await store.validate({ shapes: [{ content: SHAPES }] })).conforms,
    ).toBe(false);
    store.dispose();
  });
});

describe("Store self-validation", () => {
  const SOURCE = `
@prefix ex: <http://example.org/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:a a ex:C ; ex:name "A" .
ex:b a ex:C .
ex:S sh:targetClass ex:C ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:message "A thing needs a name."@en ] .
`;
  const RESULTS = sparql`
    PREFIX sh: <http://www.w3.org/ns/shacl#>
    SELECT ?focus ?shape ?message WHERE {
      GRAPH <urn:ke:validation> {
        ?report sh:result ?result .
        ?result sh:focusNode ?focus ; sh:sourceShape ?shape ; sh:resultMessage ?message ;
          sh:resultSeverity sh:Violation .
      }
    }`;

  it("does not validate by default", async () => {
    const store = await createStore({ sources: [{ content: SOURCE }] });
    expect(store.validation).toBeUndefined();
    expect(expectSelect(await store.query(RESULTS)).bindings).toEqual([]);
    store.dispose();
  });

  it("keeps the run and writes it into the validation graph", async () => {
    const store = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
    });
    expect(store.validation).toMatchObject({
      conforms: false,
      profile: "shacl-1.2",
      results: [{ focus: { value: "http://example.org/b" } }],
    });
    const rows = expectSelect(await store.query(RESULTS)).bindings;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      focus: "http://example.org/b",
      message: "A thing needs a name.",
    });
    expect(rows[0]?.shape).toBe(
      `_:${store.validation?.results[0]?.sourceShape.value}`,
    );
    store.dispose();
  });

  it("keeps the language and direction of a message", async () => {
    const store = await createStore({
      sources: [
        {
          content: `@prefix ex: <http://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .
            @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
            ex:a ex:name "A" .
            ex:R sh:targetNode ex:a ; sh:property [ sh:path ex:name ; sh:datatype xsd:integer ;
              sh:severity sh:Info ; sh:message "Names are optional."@en--ltr ] .`,
        },
      ],
      validation: "report",
    });
    const info = expectSelect(
      await store.query(
        sparql`SELECT ?m WHERE { GRAPH <urn:ke:validation> { ?r <http://www.w3.org/ns/shacl#resultMessage> ?m } FILTER(LANGDIR(?m) = "ltr") }`,
      ),
    );
    expect(info.bindings).toEqual([{ m: "Names are optional." }]);
    store.dispose();
  });

  it("keeps the report in the default graph and out of every validation run", async () => {
    const store = await createStore({
      sources: [
        { content: SOURCE },
        {
          content: `<http://example.org/c> <http://example.org/name> "C" .`,
          graph: "urn:other",
        },
        {
          // A shape that would target every typed node, report nodes included.
          content: `@prefix sh: <http://www.w3.org/ns/shacl#> .
            <http://example.org/Typed> sh:targetSubjectsOf <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> ;
              sh:property [ sh:path <http://example.org/name> ; sh:maxCount 1 ] .`,
        },
      ],
      validation: "report",
    });
    const reports = sparql`ASK { ?r a <http://www.w3.org/ns/shacl#ValidationReport> }`;
    expect(expectAsk(await store.query(reports)).result).toBe(true);
    const names = expectSelect(
      await store.query(
        sparql`SELECT DISTINCT ?name WHERE { ?s <http://example.org/name> ?name }`,
      ),
    );
    expect(names.bindings.map((row) => row.name).sort()).toEqual(["A", "C"]);
    // No run reads a report: not a reload, not a run by hand, not a description.
    const size = store.size;
    await store.reload();
    expect(store.validation?.results).toHaveLength(1);
    expect((await store.validate()).results).toHaveLength(1);
    expect(
      (await store.describeShapes()).shapes.some((shape) =>
        shape.key.startsWith("<urn:ke:"),
      ),
    ).toBe(false);
    // The report is not counted as data, and a run by hand puts it back.
    expect(store.size).toBe(size);
    expect(expectAsk(await store.query(reports)).result).toBe(true);
    store.dispose();
  });

  it("replaces the report on reload and joins it with the data", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-validation-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    const store = await createStore({ sources: [file], validation: "report" });
    const firstIri = expectSelect(
      await store.query(
        sparql`SELECT ?r WHERE { GRAPH <urn:ke:validation> { ?x <http://www.w3.org/ns/shacl#result> ?r } }`,
      ),
    );
    writeFileSync(
      file,
      `${SOURCE}\n<http://example.org/b> <http://example.org/name> "B" .`,
    );
    await store.reload();
    expect(store.validation).toMatchObject({ conforms: true, results: [] });
    const conforms = expectSelect(
      await store.query(
        sparql`SELECT ?c WHERE { GRAPH <urn:ke:validation> { ?x <http://www.w3.org/ns/shacl#conforms> ?c } }`,
      ),
    );
    expect(conforms.bindings).toEqual([{ c: "true" }]);
    writeFileSync(file, SOURCE);
    await store.reload();
    const again = expectSelect(
      await store.query(
        sparql`SELECT ?r WHERE { GRAPH <urn:ke:validation> { ?x <http://www.w3.org/ns/shacl#result> ?r } }`,
      ),
    );
    expect(again.bindings).toEqual(firstIri.bindings);
    const joined = expectSelect(
      await store.query(
        sparql`SELECT ?focus WHERE {
        GRAPH <urn:ke:validation> { ?r <http://www.w3.org/ns/shacl#focusNode> ?focus }
        ?focus a <http://example.org/C> }`,
      ),
    );
    expect(joined.bindings).toEqual([{ focus: "http://example.org/b" }]);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("validates a cached store and never caches the report", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-validation-cache-"));
    const cache = join(dir, "store.nq");
    const first = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
      cache,
    });
    expect(readFileSync(cache, "utf-8")).not.toContain("urn:ke:validation");
    first.dispose();
    const cached = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
      cache,
    });
    expect(cached.validation?.results).toHaveLength(1);
    await cached.reload({ force: true });
    expect(cached.validation?.results).toHaveLength(1);
    expect(readFileSync(cache, "utf-8")).not.toContain("urn:ke:validation");
    // A reload from the cache validates again too.
    await cached.reload();
    expect(cached.validation).toBeDefined();
    cached.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("sees graphs a plugin writes while a report exists", async () => {
    let write: ((sparql: string) => void) | undefined;
    const store = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
      plugins: [
        definePlugin({
          name: "writer",
          onQuery: (query, ctx) => {
            write ??= ctx.update;
            return query;
          },
        }),
      ],
    });
    const ask = sparql`ASK { <http://example.org/x> <http://example.org/y> 1 }`;
    expect(expectAsk(await store.query(ask)).result).toBe(false);
    write?.(
      "INSERT DATA { GRAPH <urn:late> { <http://example.org/x> <http://example.org/y> 1 } }",
    );
    expect(expectAsk(await store.query(ask)).result).toBe(true);
    store.dispose();
  });

  it("describes its shapes to consumers and plugins alike", async () => {
    let fromPlugin: string[] = [];
    const store = await createStore({
      sources: [{ content: SOURCE }],
      plugins: [
        definePlugin({
          name: "shapes",
          async onReady(ctx) {
            fromPlugin = (await ctx.describeShapes()).shapes.map((s) => s.key);
          },
        }),
      ],
    });
    const description = await store.describeShapes();
    expect(description.shapes.map((s) => s.key)).toEqual(fromPlugin);
    expect(fromPlugin).toContain("<http://example.org/S>");
    store.dispose();
  });

  it("records a run that cannot complete instead of refusing to serve", async () => {
    const store = await createStore({
      sources: [
        {
          content: `@prefix sh: <http://www.w3.org/ns/shacl#> . @prefix ex: <http://example.org/> .
              ex:a ex:p 1 .
              ex:S sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:defaultValue [ sh:path ex:q ] ] .`,
        },
      ],
      validation: "report",
    });
    expect(store.validation).toMatchObject({ conforms: false, results: [] });
    expect(store.validation?.error).toBe(
      "SHACL: the property shape on <http://example.org/p> of <http://example.org/S> has a non-constant node expression in sh:defaultValue, which is not supported",
    );
    const error = expectSelect(
      await store.query(
        sparql`SELECT ?e WHERE { GRAPH <urn:ke:validation> { ?r <urn:ke:validation#error> ?e } }`,
      ),
    );
    expect(error.bindings).toEqual([{ e: store.validation?.error }]);
    const data = expectAsk(
      await store.query(
        sparql`ASK { <http://example.org/a> <http://example.org/p> 1 }`,
      ),
    );
    expect(data.result).toBe(true);
    store.dispose();
  });

  it("keeps the previous graph, its report and its APIs when a reload fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-validation-reload-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    let fail = false;
    let generation = 0;
    const store = await createStore({
      sources: [file],
      validation: "report",
      plugins: [
        definePlugin({
          name: "breaks",
          onReady: () => ({ generation }),
          onReload() {
            if (fail) throw new Error("reload failed");
            generation++;
            return { generation };
          },
        }),
      ],
    });
    const count = sparql`SELECT (COUNT(*) AS ?n) WHERE { GRAPH <urn:ke:validation> { ?s ?p ?o } }`;
    const before = store.validation;
    const reportSize = expectSelect(await store.query(count)).bindings;
    writeFileSync(file, SOURCE.replace("ex:b a ex:C .", ""));
    fail = true;
    await expect(store.reload()).rejects.toThrow("reload failed");
    // The previous graph is still served whole, with its run and its report.
    expect(store.validation).toBe(before);
    expect(expectSelect(await store.query(count)).bindings).toEqual(reportSize);
    expect(store.api("breaks")).toEqual({ generation: 0 });
    const b = expectAsk(
      await store.query(
        sparql`ASK { <http://example.org/b> a <http://example.org/C> }`,
      ),
    );
    expect(b.result).toBe(true);
    fail = false;
    await store.reload();
    expect(store.validation?.results).toHaveLength(0);
    expect(store.api("breaks")).toEqual({ generation: 1 });
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves the previous graph whole until a reload swaps the new one in", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-reload-atomic-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    let release: () => void = () => {};
    let paused = false;
    const store = await createStore({
      sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
      plugins: [
        definePlugin({
          name: "slow",
          async onReload() {
            if (paused)
              await new Promise<void>((resolve) => (release = resolve));
          },
        }),
      ],
    });
    const before = store.validation;
    const names = sparql`SELECT ?n WHERE { ?s <http://example.org/name> ?n }`;
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "Z"'));
    paused = true;
    const reloading = store.reload();
    // Mid-reload: the old graph, whole, and its run.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(expectSelect(await store.query(names)).bindings).toEqual([
      { n: "A" },
    ]);
    expect(store.validation).toBe(before);
    release();
    await reloading;
    expect(expectSelect(await store.query(names)).bindings).toEqual([
      { n: "Z" },
    ]);
    expect(store.validation).not.toBe(before);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("validates at load and at every reload under enforce, and still serves", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-validation-enforce-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    const modes: string[] = [];
    const store = await createStore({
      sources: [{ patterns: [file], graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
      plugins: [
        definePlugin({
          name: "mode",
          onReady(ctx) {
            modes.push(ctx.validationMode);
          },
          onReload(ctx) {
            modes.push(ctx.validationMode);
          },
        }),
      ],
    });
    expect(store.validationMode).toBe("enforce");
    expect(store.validation?.results).toHaveLength(1);
    expect(expectSelect(await store.query(RESULTS)).bindings).toHaveLength(1);
    // The data stays readable: the store records, its consumers refuse.
    const data = expectAsk(
      await store.query(
        sparql`ASK { <http://example.org/b> a <http://example.org/C> }`,
      ),
    );
    expect(data.result).toBe(true);
    writeFileSync(
      file,
      SOURCE.replace("ex:b a ex:C .", 'ex:b a ex:C ; ex:name "B" .'),
    );
    await store.reload();
    expect(store.validation).toMatchObject({ conforms: true, results: [] });
    expect(modes).toEqual(["enforce", "enforce"]);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps definitions loaded into the definitions graph apart from the data", async () => {
    const store = await createStore({
      sources: [
        {
          content: SOURCE.split("ex:a a ex:C")[0] as string,
          graph: DEFINITIONS_GRAPH,
        },
        { content: '@prefix ex: <http://example.org/> . ex:a ex:name "A" .' },
      ],
    });
    const inDefinitions = expectAsk(
      await store.query(
        sparql`ASK { GRAPH <urn:ke:definitions> { ?s ?p "A" } }`,
      ),
    );
    const anywhere = expectAsk(await store.query(sparql`ASK { ?s ?p "A" }`));
    expect(DEFINITIONS_GRAPH).toBe("urn:ke:definitions");
    expect([inDefinitions.result, anywhere.result]).toEqual([false, true]);
    store.dispose();
  });

  it("enforces with no definitions graph: the mode promises only the shapes loaded", async () => {
    const store = await createStore({
      sources: [{ content: SOURCE }],
      validation: "enforce",
    });
    expect(store.validationMode).toBe("enforce");
    expect(store.validation?.results).toHaveLength(1);
    store.dispose();
  });

  it("validates a definitions shape as the definitions state it, whatever the data says about it", async () => {
    const DEFS = `@prefix ex: <http://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .
      @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
      ex:S a sh:NodeShape ; sh:targetClass ex:C ; sh:property ex:NameShape .
      ex:NameShape sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string .`;
    const HEAD = `@prefix ex: <http://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .
      @prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
      ex:t a ex:C .`;
    const overrides = [
      "ex:S sh:deactivated true .",
      "ex:NameShape sh:deactivated true .",
      "ex:NameShape sh:severity sh:Warning .",
      "ex:NameShape sh:condition ex:Never . ex:Never sh:hasValue ex:nothing .",
      'ex:NameShape sh:defaultValue "d" .',
      'ex:NameShape sh:values "v" .',
      "[] rdf:reifies <<( ex:NameShape sh:minCount 1 )>> ; sh:deactivated true .",
      "ex:S sh:property [ sh:path ex:name ; sh:maxCount 9 ] .",
    ];
    for (const data of ["", ...overrides]) {
      const store = await createStore({
        sources: [
          { content: DEFS, graph: DEFINITIONS_GRAPH },
          { content: `${HEAD}\n${data}` },
        ],
        validation: "enforce",
      });
      const violations = store.validation?.results.filter((r) =>
        r.severity.endsWith("Violation"),
      );
      expect({ data, violations: violations?.length }).toEqual({
        data,
        violations: 1,
      });
      store.dispose();
    }
    // A shape wholly in the data still validates: it adds a requirement.
    const added = await createStore({
      sources: [
        { content: DEFS, graph: DEFINITIONS_GRAPH },
        {
          content: `${HEAD}\nex:t ex:name "t" .\nex:D sh:targetClass ex:C ; sh:property [ sh:path ex:other ; sh:minCount 1 ] .`,
        },
      ],
      validation: "enforce",
    });
    expect(added.validation?.results).toHaveLength(1);
    added.dispose();
  });

  it("lets a plugin's context follow the graph the store serves", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-context-follow-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    let held: PluginContext | undefined;
    let fromReload: PluginContext | undefined;
    let atLoad: QueryResult | undefined;
    const store = await createStore({
      sources: [file],
      plugins: [
        definePlugin({
          name: "holds",
          async onLoad(_source, ctx) {
            atLoad ??= await ctx.query(
              sparql`ASK { <http://example.org/a> ?p ?o }`,
            );
          },
          onReady(ctx) {
            held = ctx;
          },
          onReload(ctx) {
            fromReload = ctx;
          },
        }),
      ],
    });
    // At load the graph is still empty: the context reads the one built.
    expect(atLoad).toBeDefined();
    expect(atLoad && expectAsk(atLoad).result).toBe(false);
    const names = sparql`SELECT ?n WHERE { ?s <http://example.org/name> ?n }`;
    for (const name of ["Z", "Y", "X"]) {
      writeFileSync(file, SOURCE.replace('ex:name "A"', `ex:name "${name}"`));
      await store.reload();
      // The context handed at boot reads the graph now served, never a
      // released one.
      expect(held).toBeDefined();
      expect(held && expectSelect(await held.query(names)).bindings).toEqual([
        { n: name },
      ]);
    }
    // A reload's context, once its reload is over, follows the served graph.
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "W"'));
    const last = fromReload;
    await store.reload();
    expect(last).toBeDefined();
    expect(last && expectSelect(await last.query(names)).bindings).toEqual([
      { n: "W" },
    ]);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("never swaps in a reload that a newer one overtook", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-reload-overtaken-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, SOURCE);
    let gate: Promise<void> | undefined;
    const store = await createStore({
      sources: [file],
      plugins: [
        definePlugin({
          name: "slow",
          async onReload() {
            await gate;
          },
        }),
      ],
    });
    let release: () => void = () => {};
    gate = new Promise<void>((resolve) => (release = resolve));
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "v1"'));
    const first = store.reload();
    await new Promise((resolve) => setTimeout(resolve, 10));
    gate = undefined;
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "v2"'));
    await store.reload();
    release();
    await first;
    const names = sparql`SELECT ?n WHERE { ?s <http://example.org/name> ?n }`;
    expect(expectSelect(await store.query(names)).bindings).toEqual([
      { n: "v2" },
    ]);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes the cache only for a graph it served", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-cache-served-"));
    const file = join(dir, "data.ttl");
    const cache = join(dir, "cache.nq");
    writeFileSync(file, SOURCE);
    let gate: Promise<void> | undefined;
    const store = await createStore({
      sources: [file],
      cache,
      plugins: [
        definePlugin({
          name: "slow",
          async onReload() {
            await gate;
          },
        }),
      ],
    });
    // A slow reload of v1 is overtaken by a reload of v2: v1 is never
    // served, so it never reaches the cache either.
    let release: () => void = () => {};
    gate = new Promise<void>((resolve) => (release = resolve));
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "v1"'));
    const first = store.reload({ force: true });
    await new Promise((resolve) => setTimeout(resolve, 10));
    gate = undefined;
    writeFileSync(file, SOURCE.replace('ex:name "A"', 'ex:name "v2"'));
    await store.reload({ force: true });
    release();
    await first;
    expect(readFileSync(cache, "utf-8")).toContain('"v2"');
    expect(readFileSync(cache, "utf-8")).not.toContain('"v1"');
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps memory bounded across many reloads", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-reload-memory-"));
    const file = join(dir, "data.ttl");
    const lines = ["@prefix ex: <http://example.org/> ."];
    for (let i = 0; i < 20000; i++) {
      lines.push(
        `ex:s${i} ex:p "a value long enough to weigh ${i}" ; ex:q ex:o${i % 97} .`,
      );
    }
    writeFileSync(file, lines.join("\n"));
    const store = await createStore({ sources: [file] });
    for (let i = 0; i < 4; i++) await store.reload({ force: true });
    const settled = process.memoryUsage().rss;
    for (let i = 0; i < 16; i++) await store.reload({ force: true });
    // Sixteen leaked graphs of this size would add hundreds of megabytes;
    // released ones reuse the memory the first reloads grew.
    expect(process.memoryUsage().rss - settled).toBeLessThan(120 * 1024 * 1024);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  it("keeps memory bounded across fifty reloads of a store that validates itself", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-reload-validated-memory-"));
    const file = join(dir, "data.ttl");
    const lines = [
      "@prefix ex: <http://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .",
      'ex:S a sh:NodeShape ; sh:targetClass ex:C ; sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:message "a name is required"@en ] .',
    ];
    for (let i = 0; i < 800; i++) lines.push(`ex:s${i} a ex:C .`);
    writeFileSync(file, lines.join("\n"));
    const store = await createStore({ sources: [file], validation: "report" });
    expect(store.validation?.results).toHaveLength(800);
    for (let i = 0; i < 4; i++) await store.reload({ force: true });
    // The WebAssembly memory counts as external memory.
    const settled = process.memoryUsage().external;
    // Back to back, with no turn of the event loop for finalizers to run:
    // every term a run reads, and every report quad, is freed as it goes.
    for (let i = 0; i < 46; i++) await store.reload({ force: true });
    expect(process.memoryUsage().external - settled).toBeLessThan(
      32 * 1024 * 1024,
    );
    expect(store.validation?.results).toHaveLength(800);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  }, 240_000);

  it("names its validation mode, off by default", async () => {
    const off = await createStore({ sources: [{ content: SOURCE }] });
    const report = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
    });
    expect([off.validationMode, report.validationMode]).toEqual([
      "off",
      "report",
    ]);
    off.dispose();
    report.dispose();
  });

  it("refuses a source in the validation graph and only drops what it wrote", async () => {
    await expect(
      createStore({
        sources: [{ content: SOURCE, graph: "urn:ke:validation" }],
      }),
    ).rejects.toThrow("cannot load into urn:ke:validation");
    await expect(
      createStore({
        sources: [{ patterns: ["./none.ttl"], graph: "urn:ke:validation" }],
      }),
    ).rejects.toThrow(
      "the source ./none.ttl cannot load into urn:ke:validation",
    );
    let ctxLoad:
      | ((content: string, options?: { graph?: string }) => void)
      | undefined;
    let ctxUpdate: ((sparql: string) => void) | undefined;
    const store = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
      plugins: [
        definePlugin({
          name: "writer",
          onReady(ctx) {
            ctxLoad = ctx.load;
            ctxUpdate = ctx.update;
          },
        }),
      ],
    });
    expect(() =>
      ctxLoad?.("<urn:a> <urn:b> <urn:c> .", { graph: "urn:ke:validation" }),
    ).toThrow("ctx.load() cannot load into urn:ke:validation");
    ctxUpdate?.(
      "INSERT DATA { GRAPH <urn:ke:validation> { <urn:mine> <urn:p> <urn:o> } }",
    );
    // Lifting the report out for a run by hand touches only the engine's quads.
    await store.validate();
    const mine = sparql`ASK { GRAPH <urn:ke:validation> { <urn:mine> <urn:p> <urn:o> } }`;
    expect(expectAsk(await store.query(mine)).result).toBe(true);
    store.dispose();
    const off = await createStore({
      sources: [{ content: SOURCE }],
      plugins: [
        definePlugin({
          name: "writer",
          onReady(ctx) {
            ctx.update(
              "INSERT DATA { GRAPH <urn:ke:validation> { <urn:mine> <urn:p> <urn:o> } }",
            );
          },
        }),
      ],
    });
    // With validation off, the engine never drops a graph it did not write.
    expect(expectAsk(await off.query(mine)).result).toBe(true);
    off.dispose();
  });

  it("costs the same with many named graphs as with one default graph", async () => {
    const files = Array.from(
      { length: 300 },
      (_, i) => `
      @prefix ex: <http://example.org/> .
      ex:n${i} a ex:C ; ex:name "n${i}" ; ex:next ex:n${i + 1} .`,
    );
    const shapes = `@prefix sh: <http://www.w3.org/ns/shacl#> . @prefix ex: <http://example.org/> .
      ex:S sh:targetClass ex:C ; sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:maxCount 0 ] .`;
    // The best of three rounds, for queries and for a run by hand apart:
    // load on a shared machine only ever adds time.
    const time = async (named: boolean, validation: "off" | "report") => {
      const store = await createStore({
        sources: [
          ...files.map((content, i) => ({
            content,
            ...(named ? { graph: `urn:g${i}` } : {}),
          })),
          { content: shapes },
        ],
        validation,
      });
      let queries = Number.POSITIVE_INFINITY;
      let validate = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 3; round++) {
        let start = performance.now();
        for (let i = 0; i < 20; i++) {
          await store.query(
            sparql`SELECT (COUNT(*) AS ?n) WHERE { ?a <http://example.org/next>+ ?b }`,
          );
        }
        queries = Math.min(queries, performance.now() - start);
        start = performance.now();
        await store.validate();
        validate = Math.min(validate, performance.now() - start);
      }
      store.dispose();
      return { queries, validate };
    };
    const baseline = await time(true, "off");
    const withReport = await time(true, "report");
    const oneGraph = await time(false, "report");
    // Generous bounds: the report must not multiply the cost of queries, and
    // a run by hand pays only for taking the report out and back.
    expect(withReport.queries).toBeLessThan(baseline.queries * 3 + 500);
    expect(withReport.queries).toBeLessThan(oneGraph.queries * 3 + 500);
    expect(withReport.validate).toBeLessThan(baseline.validate * 4 + 1000);
  }, 60_000);
});

describe("No validation run reads the report", () => {
  const TTL = `
@prefix ex: <http://example.org/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
ex:C a <http://www.w3.org/2002/07/owl#Class> . ex:a a ex:C .
ex:T a sh:NodeShape ; sh:targetObjectsOf rdf:type ; sh:nodeKind sh:BlankNode .
ex:U a sh:NodeShape ; sh:targetClass ex:C ;
  sh:property [ sh:path [ sh:inversePath sh:focusNode ] ; sh:maxCount 0 ] .
ex:V a sh:NodeShape ; sh:targetNode ex:a ; sh:sparql [ sh:select """
  SELECT $this WHERE { ?r <http://www.w3.org/ns/shacl#focusNode> $this }""" ] .
`;

  it("gives the same results at boot, by hand twice, and after reloads with and without the cache", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ke-no-report-"));
    const cache = join(dir, "store.nq");
    const store = await createStore({
      sources: [{ content: TTL }],
      validation: "report",
      cache,
    });
    const key = (results: { focus: { value: string } }[] | undefined) =>
      (results ?? []).map((r) => r.focus.value).sort();
    const recorded = key(store.validation?.results);
    expect(recorded.length).toBeGreaterThan(0);
    expect(recorded).not.toContain(
      "http://www.w3.org/ns/shacl#ValidationReport",
    );
    expect(recorded).not.toContain(
      "http://www.w3.org/ns/shacl#ValidationResult",
    );
    const byHand = key((await store.validate()).results);
    expect(byHand).toEqual(recorded);
    expect(key((await store.validate()).results)).toEqual(recorded);
    expect(
      key((await store.validate({ focus: ["http://example.org/a"] })).results),
    ).toEqual(recorded.filter((focus) => focus === "http://example.org/a"));
    // The cache path of reload loads on top of the store and validates again.
    await store.reload();
    expect(key(store.validation?.results)).toEqual(recorded);
    await store.reload({ force: true });
    expect(key(store.validation?.results)).toEqual(recorded);
    // The report is back after a run by hand, whole.
    const count = sparql`SELECT (COUNT(*) AS ?n) WHERE { GRAPH <urn:ke:validation> { ?s ?p ?o } }`;
    const before = expectSelect(await store.query(count)).bindings;
    await store.validate();
    expect(expectSelect(await store.query(count)).bindings).toEqual(before);
    store.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps the report out of a run restricted to focus nodes", async () => {
    // ex:W flags ex:a, so the report holds a result whose focus is ex:a.
    const store = await createStore({
      sources: [
        {
          content: `${TTL}\nex:W a sh:NodeShape ; sh:targetNode ex:a ; sh:class ex:Missing .`,
        },
      ],
      validation: "report",
    });
    const focus = "http://example.org/a";
    const recorded = (store.validation?.results ?? [])
      .filter((r) => r.focus.value === focus)
      .map((r) => r.component)
      .sort();
    const focused = (await store.validate({ focus: [focus] })).results
      .map((r) => r.component)
      .sort();
    expect(recorded).toEqual([
      "http://www.w3.org/ns/shacl#ClassConstraintComponent",
    ]);
    expect(focused).toEqual(recorded);
    store.dispose();
  });
});

describe("dump", () => {
  const sha256 = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  // A load gives every blank node a new label, so two stores holding the
  // same quads are compared with the labels taken out.
  const readLines = (nquads: string) =>
    nquads
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/_:[0-9a-z]+/gi, "_:b"))
      .sort();
  // An IRI that is not absolute: a store holds it, the N-Quads parser
  // refuses it (oxigraph 0.5.6).
  const UNCHECKED =
    '<http://example.org/a> <http://example.org/p> "valid" .\n' +
    '<http://example.org/b> <not-absolute> "unchecked" .\n';
  const WELL_FORMED = '<http://example.org/a> <http://example.org/p> "one" .\n';

  it("gives a store made from it the same quads in the same graphs", async () => {
    const store = await createStore({
      sources: [
        {
          content:
            '@prefix ex: <http://example.org/> . ex:a ex:p [ ex:q "nested" ] .',
        },
        {
          content: '<http://example.org/b> <http://example.org/p> "data" .',
          graph: "urn:test:data",
        },
        {
          content:
            "<http://example.org/C> a <http://www.w3.org/2002/07/owl#Class> .",
          graph: DEFINITIONS_GRAPH,
        },
      ],
    });
    const nquads = store.dump();
    const copy = await createStore({
      sources: [],
      dump: { nquads, sha256: sha256(nquads) },
    });

    expect(readLines(nquads)).toHaveLength(4);
    expect(readLines(copy.dump())).toEqual(readLines(nquads));
    expect(copy.size).toBe(store.size);
    const data = await copy.query(
      sparql`ASK { GRAPH <urn:test:data> { <http://example.org/b> <http://example.org/p> "data" } }`,
    );
    expect(expectAsk(data).result).toBe(true);
    const definitions = await copy.query(
      sparql`ASK { GRAPH <urn:ke:definitions> { <http://example.org/C> a <http://www.w3.org/2002/07/owl#Class> } }`,
    );
    expect(expectAsk(definitions).result).toBe(true);
    store.dispose();
    copy.dispose();
  });

  it("leaves the validation report out and in the store", async () => {
    const store = await createStore({
      sources: [
        {
          content: `
@prefix ex: <http://example.org/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
ex:a a ex:C .
ex:S a sh:NodeShape ; sh:targetClass ex:C ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ] .`,
        },
      ],
      validation: "report",
    });
    const report = sparql`SELECT (COUNT(*) AS ?n) WHERE { GRAPH <urn:ke:validation> { ?s ?p ?o } }`;
    const before = expectSelect(await store.query(report)).bindings;
    expect(store.validation?.results).toHaveLength(1);

    const nquads = store.dump();

    expect(nquads).not.toContain("urn:ke:validation");
    expect(readLines(nquads)).toHaveLength(store.size);
    expect(expectSelect(await store.query(report)).bindings).toEqual(before);

    const copy = await createStore({
      sources: [],
      dump: { nquads, sha256: sha256(nquads) },
      validation: "report",
    });
    expect(copy.validation?.results).toHaveLength(1);
    expect(copy.size).toBe(store.size);
    store.dispose();
    copy.dispose();
  });

  it("loads terms the parser refuses when the checksum matches", async () => {
    const store = await createStore({
      sources: [],
      dump: { nquads: UNCHECKED, sha256: sha256(UNCHECKED) },
    });
    const valid = await store.query(
      sparql`ASK { <http://example.org/a> <http://example.org/p> "valid" }`,
    );
    expect(expectAsk(valid).result).toBe(true);
    const unchecked = await store.query(
      sparql`ASK { <http://example.org/b> ?p "unchecked" }`,
    );
    expect(expectAsk(unchecked).result).toBe(true);
    store.dispose();
  });

  it("rejects terms the parser refuses when the checksum does not match", async () => {
    await expect(
      createStore({
        sources: [],
        dump: { nquads: UNCHECKED, sha256: sha256("different bytes") },
      }),
    ).rejects.toThrow(/the dump cannot be loaded/);
  });

  it("rejects terms the parser refuses when there is no checksum", async () => {
    await expect(
      createStore({ sources: [], dump: { nquads: UNCHECKED } }),
    ).rejects.toThrow(/the dump cannot be loaded/);
  });

  it("loads well-formed text with no checksum or one that does not match", async () => {
    for (const dump of [
      { nquads: WELL_FORMED },
      { nquads: WELL_FORMED, sha256: sha256("different bytes") },
    ]) {
      const store = await createStore({ sources: [], dump });
      const result = await store.query(
        sparql`ASK { <http://example.org/a> <http://example.org/p> "one" }`,
      );
      expect(expectAsk(result).result).toBe(true);
      store.dispose();
    }
  });

  it("rejects text that is not N-Quads even when the checksum matches", async () => {
    const text = "NOT VALID NQUADS <<<>>>";
    await expect(
      createStore({
        sources: [],
        dump: { nquads: text, sha256: sha256(text) },
      }),
    ).rejects.toThrow(/the dump cannot be loaded/);
  });

  it("holds the dump and the sources together", async () => {
    const store = await createStore({
      sources: [
        { content: '<http://example.org/b> <http://example.org/p> "two" .' },
      ],
      dump: { nquads: WELL_FORMED },
    });
    const result = await store.query(
      sparql`SELECT ?o WHERE { ?s <http://example.org/p> ?o } ORDER BY ?o`,
    );
    expect(expectSelect(result).bindings).toEqual([{ o: "one" }, { o: "two" }]);
    store.dispose();
  });

  it("keeps the dump when the store reloads", async () => {
    const store = await createStore({
      sources: [],
      dump: { nquads: WELL_FORMED },
    });
    await store.reload({ force: true });
    expect(store.size).toBe(1);
    store.dispose();
  });
});
