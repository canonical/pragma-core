import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import { sparql } from "./sparql.js";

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
    // No run reads a report: not the recorded one, not a run by hand, not a description.
    const size = store.size;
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

  it("gives a result the same IRI in every store over the same data, and joins it with the data", async () => {
    const RESULT_IRIS = sparql`SELECT ?r WHERE { GRAPH <urn:ke:validation> { ?x <http://www.w3.org/ns/shacl#result> ?r } }`;
    const store = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
    });
    const fixed = await createStore({
      sources: [
        {
          content: `${SOURCE}\n<http://example.org/b> <http://example.org/name> "B" .`,
        },
      ],
      validation: "report",
    });
    const again = await createStore({
      sources: [{ content: SOURCE }],
      validation: "report",
    });

    expect(fixed.validation).toMatchObject({ conforms: true, results: [] });
    const conforms = expectSelect(
      await fixed.query(
        sparql`SELECT ?c WHERE { GRAPH <urn:ke:validation> { ?x <http://www.w3.org/ns/shacl#conforms> ?c } }`,
      ),
    );
    expect(conforms.bindings).toEqual([{ c: "true" }]);
    const first = expectSelect(await store.query(RESULT_IRIS)).bindings;
    expect(first).toHaveLength(1);
    expect(expectSelect(await again.query(RESULT_IRIS)).bindings).toEqual(
      first,
    );
    const joined = expectSelect(
      await again.query(
        sparql`SELECT ?focus WHERE {
        GRAPH <urn:ke:validation> { ?r <http://www.w3.org/ns/shacl#focusNode> ?focus }
        ?focus a <http://example.org/C> }`,
      ),
    );
    expect(joined.bindings).toEqual([{ focus: "http://example.org/b" }]);
    store.dispose();
    fixed.dispose();
    again.dispose();
  });

  it("describes its shapes", async () => {
    const store = await createStore({ sources: [{ content: SOURCE }] });
    const description = await store.describeShapes();
    expect(description.shapes.map((shape) => shape.key)).toContain(
      "<http://example.org/S>",
    );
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

  it("validates when it is made under enforce, and still serves", async () => {
    const store = await createStore({
      sources: [{ content: SOURCE, graph: DEFINITIONS_GRAPH }],
      validation: "enforce",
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
    store.dispose();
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
    // A dump is the one way a quad the engine did not write gets there.
    const foreign = "<urn:mine> <urn:p> <urn:o> <urn:ke:validation> .\n";
    const mine = sparql`ASK { GRAPH <urn:ke:validation> { <urn:mine> <urn:p> <urn:o> } }`;
    const store = await createStore({
      sources: [{ content: SOURCE }],
      dump: { nquads: foreign },
      validation: "report",
    });
    // Lifting the report out for a run by hand touches only the engine's quads.
    await store.validate();
    expect(expectAsk(await store.query(mine)).result).toBe(true);
    store.dispose();
    const off = await createStore({
      sources: [{ content: SOURCE }],
      dump: { nquads: foreign },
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

  it("gives the same results when the store is made, by hand twice, and in a store made from its dump", async () => {
    const store = await createStore({
      sources: [{ content: TTL }],
      validation: "report",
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
    // A store made from the dump validates a graph that holds no report.
    const copy = await createStore({
      sources: [],
      dump: { nquads: store.dump() },
      validation: "report",
    });
    expect(key(copy.validation?.results)).toEqual(recorded);
    // The report is back after a run by hand, whole.
    const count = sparql`SELECT (COUNT(*) AS ?n) WHERE { GRAPH <urn:ke:validation> { ?s ?p ?o } }`;
    const before = expectSelect(await store.query(count)).bindings;
    await store.validate();
    expect(expectSelect(await store.query(count)).bindings).toEqual(before);
    store.dispose();
    copy.dispose();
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

describe("N-Quads sources", () => {
  const NQUADS =
    '<http://example.org/a> <http://example.org/p> "named" <urn:test:named> .\n' +
    '<http://example.org/b> <http://example.org/p> "unnamed" .\n';
  const named = sparql`ASK { GRAPH <urn:test:named> { <http://example.org/a> <http://example.org/p> "named" } }`;

  it("loads inline content into the graphs its statements name", async () => {
    const store = await createStore({
      sources: [{ content: NQUADS, format: "nquads" }],
    });

    expect(store.size).toBe(2);
    expect(expectAsk(await store.query(named)).result).toBe(true);
    const elsewhere = await store.query(
      sparql`ASK { GRAPH ?g { <http://example.org/b> <http://example.org/p> "unnamed" } }`,
    );
    expect(expectAsk(elsewhere).result).toBe(false);
  });

  it("sends the statements that name no graph to the source's graph", async () => {
    const store = await createStore({
      sources: [{ content: NQUADS, format: "nquads", graph: "urn:test:rest" }],
    });

    expect(expectAsk(await store.query(named)).result).toBe(true);
    const rest = await store.query(
      sparql`ASK { GRAPH <urn:test:rest> { <http://example.org/b> <http://example.org/p> "unnamed" } }`,
    );
    expect(expectAsk(rest).result).toBe(true);
  });

  it("loads .nq and .nquads files through a pattern", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-format-"));
    writeFileSync(join(tmpDir, "one.nq"), NQUADS, "utf-8");
    writeFileSync(
      join(tmpDir, "two.nquads"),
      '<http://example.org/c> <http://example.org/p> "other" <urn:test:other> .\n',
      "utf-8",
    );

    try {
      const store = await createStore({ sources: ["*.nq*"], cwd: tmpDir });

      expect(store.size).toBe(3);
      expect(expectAsk(await store.query(named)).result).toBe(true);
      const other = await store.query(
        sparql`ASK { GRAPH <urn:test:other> { <http://example.org/c> <http://example.org/p> "other" } }`,
      );
      expect(expectAsk(other).result).toBe(true);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("holds an N-Quads source and a Turtle source together", async () => {
    const store = await createStore({
      sources: [
        { content: NQUADS, format: "nquads" },
        { content: '<http://example.org/c> <http://example.org/p> "turtle" .' },
      ],
    });

    const result = await store.query(
      sparql`SELECT ?o WHERE { ?s <http://example.org/p> ?o } ORDER BY ?o`,
    );
    expect(expectSelect(result).bindings).toEqual([
      { o: "named" },
      { o: "turtle" },
      { o: "unnamed" },
    ]);
  });

  it("refuses content with a statement in the validation graph, and names the source", async () => {
    const foreign = "<urn:mine> <urn:p> <urn:o> <urn:ke:validation> .\n";
    const tmpDir = mkdtempSync(join(tmpdir(), "ke-format-"));
    const file = join(tmpDir, "foreign.nq");
    writeFileSync(file, foreign, "utf-8");

    try {
      await expect(
        createStore({ sources: [{ content: foreign, format: "nquads" }] }),
      ).rejects.toThrow(
        "ke: the source inline cannot load into urn:ke:validation: that graph holds the store's validation report",
      );
      await expect(
        createStore({
          sources: [
            {
              content: foreign,
              format: "nquads",
              path: "kept.nq",
              trusted: true,
            },
          ],
        }),
      ).rejects.toThrow(
        "the source kept.nq cannot load into urn:ke:validation",
      );
      await expect(createStore({ sources: [file] })).rejects.toThrow(
        `the source ${file} cannot load into urn:ke:validation`,
      );
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("refuses shapes with a statement in the validation graph", async () => {
    const store = await createStore({
      sources: [{ content: NQUADS, format: "nquads" }],
    });

    await expect(
      store.validate({
        shapes: [
          {
            content: "<urn:mine> <urn:p> <urn:o> <urn:ke:validation> .\n",
            format: "nquads",
            path: "shapes.nq",
          },
        ],
      }),
    ).rejects.toThrow(
      "the source shapes.nq cannot load into urn:ke:validation",
    );
  });
});

describe("trusted inline sources", () => {
  // An IRI that is not absolute: a store holds it, the parser refuses it
  // (oxigraph 0.5.6).
  const UNCHECKED =
    '<http://example.org/a> <http://example.org/p> "valid" .\n' +
    '<http://example.org/b> <not-absolute> "unchecked" .\n';
  const unchecked = sparql`ASK { <http://example.org/b> ?p "unchecked" }`;

  it("loads a term the parser refuses", async () => {
    const store = await createStore({
      sources: [{ content: UNCHECKED, format: "nquads", trusted: true }],
    });

    expect(store.size).toBe(2);
    expect(expectAsk(await store.query(unchecked)).result).toBe(true);
  });

  it("rejects the same content when trusted is false or left out", async () => {
    await expect(
      createStore({
        sources: [{ content: UNCHECKED, format: "nquads", trusted: false }],
      }),
    ).rejects.toThrow();
    await expect(
      createStore({ sources: [{ content: UNCHECKED, format: "nquads" }] }),
    ).rejects.toThrow();
  });

  it("rejects text that is not in the source's format", async () => {
    await expect(
      createStore({
        sources: [
          {
            content: "NOT VALID NQUADS <<<>>>",
            format: "nquads",
            trusted: true,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it("applies to every format", async () => {
    await expect(
      createStore({ sources: [{ content: UNCHECKED, format: "ntriples" }] }),
    ).rejects.toThrow();

    const store = await createStore({
      sources: [
        {
          content: UNCHECKED,
          format: "ntriples",
          graph: "urn:test:trusted",
          trusted: true,
        },
      ],
    });

    const result = await store.query(
      sparql`ASK { GRAPH <urn:test:trusted> { <http://example.org/b> ?p "unchecked" } }`,
    );
    expect(expectAsk(result).result).toBe(true);
  });
});

describe("serialize", () => {
  // A load gives every blank node a new label, so two stores holding the
  // same quads are compared with the labels taken out.
  const readLines = (nquads: string) =>
    nquads
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/_:[0-9a-z]+/gi, "_:b"))
      .sort();

  it("gives a store made from the text the same quads in the same graphs", async () => {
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

    const nquads = store.serialize();
    const copy = await createStore({
      sources: [{ content: nquads, format: "nquads", trusted: true }],
    });

    expect(readLines(nquads)).toHaveLength(4);
    expect(readLines(copy.serialize())).toEqual(readLines(nquads));
    expect(copy.size).toBe(store.size);
    const data = await copy.query(
      sparql`ASK { GRAPH <urn:test:data> { <http://example.org/b> <http://example.org/p> "data" } }`,
    );
    expect(expectAsk(data).result).toBe(true);
    const definitions = await copy.query(
      sparql`ASK { GRAPH <urn:ke:definitions> { <http://example.org/C> a <http://www.w3.org/2002/07/owl#Class> } }`,
    );
    expect(expectAsk(definitions).result).toBe(true);
  });

  it("gives text a source loads without being trusted", async () => {
    const store = await createStore({
      sources: [
        {
          content:
            '@prefix ex: <http://example.org/> . ex:a ex:p [ ex:q "nested"@en ] , 1.5 .',
          graph: "urn:test:data",
        },
      ],
    });

    const copy = await createStore({
      sources: [{ content: store.serialize(), format: "nquads" }],
    });

    expect(readLines(copy.serialize())).toEqual(readLines(store.serialize()));
  });

  it("leaves the validation report out of the text and in the store", async () => {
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

    const nquads = store.serialize();

    expect(nquads).not.toContain("urn:ke:validation");
    expect(readLines(nquads)).toHaveLength(store.size);
    expect(expectSelect(await store.query(report)).bindings).toEqual(before);

    const copy = await createStore({
      sources: [{ content: nquads, format: "nquads" }],
      validation: "report",
    });
    expect(copy.validation?.results).toHaveLength(1);
    expect(copy.size).toBe(store.size);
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
});
