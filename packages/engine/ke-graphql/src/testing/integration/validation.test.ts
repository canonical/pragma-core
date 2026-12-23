// =============================================================================
// The validation report in GraphQL: one source — the store's own recorded
// run — served as Query.validation and EntityMeta.violations, and equal to
// what SPARQL reads from the store's validation graph.
// =============================================================================

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore, type Store, type ValidationMode } from "@canonical/ke";
import { graphql } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  type CompilerResult,
  compile,
  type SchemaPluginOptions,
} from "../../lib/compiler/index.js";
import { PREFIXES } from "../index.js";

const TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .

ex:Block a owl:Class ; graphql:expose true .
ex:Hidden a owl:Class .
ex:tier a owl:DatatypeProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string ; rdfs:label "tier" .
ex:note a owl:DatatypeProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:secret a owl:DatatypeProperty ; rdfs:domain ex:Hidden ; rdfs:range xsd:string .

ex:button a ex:Block ; rdfs:label "Button" ; ex:note "x" .
ex:card a ex:Block ; rdfs:label "Card" ; ex:tier "global" .
ex:h1 a ex:Hidden .
[] a ex:Block ; ex:tier "global", "apps" .

ex:BlockShape a sh:NodeShape ; sh:targetClass ex:Block ;
  sh:property [ sh:path ex:tier ; sh:minCount 1 ; sh:maxCount 1 ; sh:message "A block needs exactly one tier." ] ;
  sh:property [ sh:path ex:note ; sh:maxCount 0 ; sh:severity sh:Warning ] .
ex:HiddenShape a sh:NodeShape ; sh:targetClass ex:Hidden ;
  sh:property [ sh:path ex:secret ; sh:minCount 1 ; sh:severity sh:Info ] .
`;

let stores: Store[] = [];
afterEach(() => {
  for (const store of stores) store.dispose();
  stores = [];
});

const setup = async (
  validation: ValidationMode,
  options: SchemaPluginOptions = {},
  ttl = TTL,
): Promise<{ result: CompilerResult; store: Store }> => {
  const store = await createStore({
    sources: [{ content: ttl }],
    prefixes: PREFIXES,
    validation,
  });
  stores.push(store);
  return { result: await compile(store, options), store };
};

const run = async (
  compiled: { result: CompilerResult; store: Store },
  source: string,
  variableValues?: Record<string, unknown>,
) => {
  const response = await graphql({
    schema: compiled.result.schema,
    source,
    variableValues,
    contextValue: compiled.result.createContext(compiled.store),
  });
  expect(response.errors).toBeUndefined();
  return response.data as Record<string, never>;
};

describe("the validation report in GraphQL", () => {
  it("answers null when the store does not validate itself", async () => {
    const compiled = await setup("off");
    const data = await run(
      compiled,
      `{ validation { conforms } block(uri: "ex:button") { _meta { violations { message } } } }`,
    );
    expect(data).toEqual({
      validation: null,
      block: { _meta: { violations: null } },
    });
  });

  it("tells a store without violations from SHACL's conforms, and counts by severity", async () => {
    const compiled = await setup(
      "report",
      {},
      `${TTL}\nex:button ex:tier "global" .\n[] a ex:Block ; ex:tier "x" .`,
    );
    const data = await run(
      compiled,
      `{ validation { error violationFree conforms profile
          total: resultCount violations: resultCount(severity: VIOLATION)
          warnings: resultCount(severity: WARNING) infos: resultCount(severity: INFO) } }`,
    );
    expect(data.validation).toEqual({
      error: null,
      violationFree: false,
      conforms: false,
      profile: "shacl-1.2",
      total: 3,
      violations: 1,
      warnings: 1,
      infos: 1,
    });
  });

  it("serves each result, worded, with its focus, field and shape", async () => {
    const compiled = await setup("report");
    const data = await run(
      compiled,
      `{ validation { violationFree results(severity: VIOLATION) { edges { node {
          focusUri focus { uri } path property { name label } value component severity
          sourceShape message fr: message(lang: "fr") } } } } }`,
    );
    const nodes = (
      data.validation as {
        results: { edges: Array<{ node: Record<string, unknown> }> };
      }
    ).results.edges.map((edge) => edge.node);
    expect(nodes).toHaveLength(2);
    const button = nodes.find(
      (node) => node.focusUri === "http://example.org/button",
    );
    expect(button).toMatchObject({
      focus: { uri: "http://example.org/button" },
      path: "ex:tier",
      property: { name: "tier", label: "tier" },
      value: null,
      component: "http://www.w3.org/ns/shacl#MinCountConstraintComponent",
      severity: "VIOLATION",
      message: "A block needs exactly one tier.",
      fr: "A block needs exactly one tier.",
    });
    expect(String(button?.sourceShape)).toMatch(/^urn:ke:shape:/);
    // A blank focus node has no IRI and no entity.
    const blank = nodes.find((node) => node.focusUri === null);
    expect(blank).toMatchObject({ focus: null, property: null, value: null });
  });

  it("names the broken shapes, their targets, severities and the things that break them", async () => {
    const compiled = await setup("report");
    const data = await run(
      compiled,
      `{ validation { shapes { shape nodeShape targets { kind value } severity resultCount }
          warnings: shapes(severity: WARNING) { resultCount } } }`,
    );
    const { shapes, warnings } = data.validation as {
      shapes: Array<Record<string, unknown>>;
      warnings: unknown[];
    };
    expect(shapes.map((s) => [s.severity, s.resultCount])).toEqual([
      ["VIOLATION", 2],
      ["WARNING", 1],
      ["INFO", 1],
    ]);
    expect(shapes[0]).toMatchObject({
      nodeShape: "http://example.org/BlockShape",
      targets: [
        { kind: "class", value: "http://example.org/Block" },
        { kind: "explicit", value: "http://example.org/BlockShape" },
      ],
    });
    expect(warnings).toEqual([{ resultCount: 1 }]);
    const id = shapes[0]?.shape as string;
    const one = await run(
      compiled,
      `query($id: String!) { validation {
          shape(id: $id) { resultCount results(first: 1) { edges { node { focusUri } } pageInfo { hasNextPage } } }
          byShape: results(shape: $id) { edges { node { severity } } }
          missing: shape(id: "http://example.org/none") { shape } } }`,
      { id },
    );
    expect(one.validation).toMatchObject({
      shape: { resultCount: 2, results: { pageInfo: { hasNextPage: true } } },
      byShape: {
        edges: [
          { node: { severity: "VIOLATION" } },
          { node: { severity: "VIOLATION" } },
        ],
      },
      missing: null,
    });
  });

  it("describes the broken shapes from one reading of the shapes per run", async () => {
    const compiled = await setup("report");
    const run1 = compiled.store.validation;
    expect(run1).toBeDefined();
    const data = await run(
      compiled,
      `{ validation { shapes { nodeShape targets { kind value } } } }`,
    );
    expect((data.validation as { shapes: unknown[] }).shapes).toHaveLength(3);
  });

  it("serves an entity's own results on _meta.violations", async () => {
    const compiled = await setup("report");
    const data = await run(
      compiled,
      `{ block(uri: "ex:button") { _meta {
          all: violations { severity message }
          violations(severity: VIOLATION) { message } } }
         validation { results(focus: "http://example.org/button") { edges { node { message } } } } }`,
    );
    expect(data.block).toEqual({
      _meta: {
        all: [
          {
            severity: "WARNING",
            message: "ex:button has too many values for ex:note.",
          },
          { severity: "VIOLATION", message: "A block needs exactly one tier." },
        ],
        violations: [{ message: "A block needs exactly one tier." }],
      },
    });
    expect(
      (data.validation as { results: { edges: unknown[] } }).results.edges,
    ).toHaveLength(2);
    const card = await run(
      compiled,
      `{ block(uri: "ex:card") { _meta { violations { message } } }
         blocks { edges { node { _meta { violations { message } } } } } }`,
    );
    expect(card.block).toEqual({ _meta: { violations: [] } });
  });

  it("counts, lists and names nothing about an unexposed thing under mode explicit", async () => {
    const compiled = await setup(
      "report",
      { mode: "explicit" },
      `${TTL}\nex:NodeShape2 sh:targetNode ex:button, ex:h1 ; sh:class ex:Missing .`,
    );
    const data = await run(
      compiled,
      `{ validation { total: resultCount infos: resultCount(severity: INFO)
          results { edges { node { focusUri } } }
          shapes { severity resultCount targets { kind value } results { edges { node { focusUri } } } } } }`,
    );
    const report = data.validation as {
      total: number;
      infos: number;
      results: { edges: Array<{ node: { focusUri: string } }> };
      shapes: Array<{
        severity: string;
        resultCount: number;
        targets: Array<{ kind: string; value: string }>;
      }>;
    };
    // The blank block and the hidden ex:h1 are neither counted nor listed.
    expect(report.total).toBe(3);
    expect(report.infos).toBe(0);
    expect(report.results.edges.map((e) => e.node.focusUri)).toEqual([
      "http://example.org/button",
      "http://example.org/button",
      "http://example.org/button",
    ]);
    expect(report.shapes.map((s) => s.severity)).not.toContain("INFO");
    const targets = report.shapes.flatMap((s) => s.targets);
    expect(targets).not.toContainEqual({
      kind: "class",
      value: "http://example.org/Hidden",
    });
    expect(targets.some((t) => t.kind === "node")).toBe(false);
    expect(targets).toContainEqual({
      kind: "class",
      value: "http://example.org/Block",
    });
  });

  it("leaves the report out of a schema that must not serve it", async () => {
    const compiled = await setup("report", { validationReport: false });
    const types = compiled.result.schema.getTypeMap();
    expect(
      compiled.result.schema.getQueryType()?.getFields().validation,
    ).toBeUndefined();
    expect(types.ValidationReport).toBeUndefined();
    expect(
      (
        types.EntityMeta as unknown as { getFields(): Record<string, unknown> }
      ).getFields().violations,
    ).toBeUndefined();
  });

  it("reports a run that could not complete, and withholds its reason under mode explicit", async () => {
    // The compiler refuses a store whose shapes it cannot read, so the
    // schema comes from a good store and serves another store's failed run.
    const good = await setup("report");
    const broken = await createStore({
      sources: [
        {
          content: `${TTL}\nex:Broken sh:targetNode ex:card ; sh:property [ sh:path ex:tier ; sh:defaultValue [ sh:path ex:x ] ] .`,
        },
      ],
      prefixes: PREFIXES,
      validation: "report",
    });
    stores.push(broken);
    const ask = async (result: CompilerResult) =>
      (
        await graphql({
          schema: result.schema,
          source: `{ validation { error violationFree conforms total: resultCount } }`,
          contextValue: result.createContext(broken),
        })
      ).data;
    expect(await ask(good.result)).toEqual({
      validation: {
        error:
          "SHACL: the property shape on <http://example.org/tier> of <http://example.org/Broken> has a non-constant node expression in sh:defaultValue, which is not supported",
        violationFree: false,
        conforms: false,
        total: 0,
      },
    });
    const explicit = await compile(good.store, { mode: "explicit" });
    expect(await ask(explicit)).toEqual({
      validation: {
        error: "The validation run could not complete.",
        violationFree: false,
        conforms: false,
        total: 0,
      },
    });
  });

  it("serves a run that failed though the shapes could be read, from the same store", async () => {
    const compiled = await setup(
      "report",
      {},
      `${TTL}\nex:Fails sh:targetNode ex:card ; sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .`,
    );
    const data = await run(
      compiled,
      `{ validation { error violationFree conforms } }`,
    );
    expect(data.validation).toEqual({
      error: "SHACL: a SPARQL constraint reported a failure",
      violationFree: false,
      conforms: false,
    });
  });

  it("never serves violationFree or conforms as null outside mode explicit", async () => {
    for (const mode of ["auto", "annotated"] as const) {
      const compiled = await setup("report", { mode });
      const data = await run(
        compiled,
        `{ validation { violationFree conforms } }`,
      );
      expect(data.validation).toEqual({
        violationFree: false,
        conforms: false,
      });
    }
  });

  it("does not claim a store is violation-free when mode explicit hides violations", async () => {
    const compiled = await setup(
      "report",
      { mode: "explicit" },
      `${TTL}\nex:HiddenRule sh:targetClass ex:Hidden ; sh:property [ sh:path ex:secret ; sh:minCount 1 ] .\nex:button ex:tier "t" .\n`,
    );
    const data = await run(
      compiled,
      `{ validation { violationFree conforms violations: resultCount(severity: VIOLATION) } }`,
    );
    expect(data.validation).toEqual({
      violationFree: null,
      conforms: null,
      violations: 0,
    });
  });

  it("keeps a result's id and cursor across a reload that adds a result", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kg-ids-"));
    const file = join(dir, "data.ttl");
    writeFileSync(file, TTL);
    const store = await createStore({
      sources: [file],
      prefixes: PREFIXES,
      validation: "report",
    });
    stores.push(store);
    const result = await compile(store);
    const page = async (after?: string) =>
      (
        await graphql({
          schema: result.schema,
          source: `query($a: String) { validation { results(first: 100, after: $a) { edges { cursor node { id sourceShape } } } } }`,
          variableValues: { a: after ?? null },
          contextValue: result.createContext(store),
        })
      ).data as {
        validation: {
          results: {
            edges: Array<{
              cursor: string;
              node: { id: string; sourceShape: string };
            }>;
          };
        };
      };
    const before = (await page()).validation.results.edges;
    writeFileSync(file, `${TTL}\nex:aaa a ex:Block .`);
    await store.reload();
    const after = (await page()).validation.results.edges;
    expect(after).toHaveLength(before.length + 1);
    for (const edge of before) {
      expect(after).toContainEqual(edge);
      expect(edge.node.id).toMatch(/^urn:ke:validation#result-/);
      expect(edge.node.sourceShape).toMatch(/^urn:ke:shape:/);
    }
    // Paging on from a cursor taken before the reload neither repeats nor skips.
    const last = before.at(-1) as { cursor: string; node: { id: string } };
    const rest = (await page(last.cursor)).validation.results.edges;
    const position = after.findIndex((edge) => edge.node.id === last.node.id);
    expect(rest).toEqual(after.slice(position + 1));
    rmSync(dir, { recursive: true, force: true });
  });

  it("serves the same results SPARQL reads from the validation graph", async () => {
    const compiled = await setup("report");
    const data = await run(
      compiled,
      `{ validation { results(first: 100) { edges { node { focusUri sourceShape severity } } } } }`,
    );
    const fromGraphql = (
      data.validation as {
        results: {
          edges: Array<{
            node: {
              focusUri: string | null;
              sourceShape: string;
              severity: string;
            };
          }>;
        };
      }
    ).results.edges
      .map(
        ({ node }) =>
          `${node.focusUri ?? "blank"} ${node.sourceShape} ${node.severity}`,
      )
      .sort();
    const rows = await compiled.store.query(
      `
      PREFIX sh: <http://www.w3.org/ns/shacl#>
      SELECT ?focus ?shape ?severity WHERE { GRAPH <urn:ke:validation> {
        ?report sh:result ?r . ?r sh:focusNode ?focus ; <urn:ke:validation#shape> ?shape ; sh:resultSeverity ?severity } }` as never,
    );
    const fromSparql = (
      rows as { bindings: Array<Record<string, string>> }
    ).bindings
      .map((row) => {
        const focus = row.focus as string;
        const shape = row.shape as string;
        return `${focus.startsWith("_:") ? "blank" : focus} ${shape} ${(row.severity as string).split("#")[1]?.toUpperCase()}`;
      })
      .sort();
    expect(fromGraphql).toEqual(fromSparql);
    // The report is not data: the schema has no type for it, and the class
    // counts are the data's own.
    expect(
      compiled.result.extraction.instanceStats.has(
        "http://www.w3.org/ns/shacl#ValidationResult",
      ),
    ).toBe(false);
  });

  it("serves node-level results, other severities and empty lookups", async () => {
    const compiled = await setup(
      "report",
      {},
      `${TTL}
ex:part a owl:ObjectProperty ; rdfs:domain ex:Block ; rdfs:range ex:Part .
ex:Part a owl:Class .
ex:card ex:part [ a ex:Part ] .
ex:CardShape sh:targetNode ex:card ; sh:class ex:Missing .
ex:NobodyShape sh:targetNode ex:nobody ; sh:nodeKind sh:Literal .
ex:TierShape sh:targetSubjectsOf ex:tier ;
  sh:property [ sh:path ex:tier ; sh:datatype xsd:integer ; sh:severity ex:Custom ] .
ex:aa a ex:Block ; ex:tier "x" .
ex:zz a ex:Block .
ex:MixedShape sh:targetNode ex:aa, ex:zz ;
  sh:property [ sh:path ex:tier ; sh:minCount 1 ; sh:maxCount 0 {| sh:severity sh:Warning |} ] .
ex:ElsewhereShape sh:targetNode ex:button, ex:ghost ;
  sh:property [ sh:path ex:elsewhere ; sh:minCount 1 ] .`,
    );
    const data = await run(
      compiled,
      `{ validation {
          node: results(focus: "http://example.org/card", severity: VIOLATION) { edges { node {
            path sourceShape property { name } value message(lang: null) } } }
          nobody: results(focus: "http://example.org/nobody") { edges { node { focus { uri } property { name } value } } }
          elsewhere: results(focus: "http://example.org/button", severity: VIOLATION) { edges { node { path property { name } } } }
          none: results(focus: "http://example.org/none") { edges { node { message } } }
          ghost: results(focus: "http://example.org/ghost") { edges { node { path property { name } } } }
          other: resultCount(severity: OTHER)
          shapes { shape nodeShape severity targets { kind value } } }
        block(uri: "ex:card") { parts { _meta { violations { message } } } } }`,
    );
    const report = data.validation as Record<
      string,
      { edges: Array<{ node: Record<string, unknown> }> }
    > & {
      other: number;
      shapes: Array<{
        shape: string;
        nodeShape: string | null;
        severity: string;
        targets: unknown[];
      }>;
    };
    expect(report.node.edges.map((e) => e.node)).toEqual([
      {
        path: null,
        sourceShape: "http://example.org/CardShape",
        property: null,
        value: "http://example.org/card",
        message:
          "ex:card has a value for the node itself that is not of the required class: ex:card.",
      },
    ]);
    expect(report.nobody.edges.map((e) => e.node)).toEqual([
      { focus: null, property: null, value: "http://example.org/nobody" },
    ]);
    expect(report.elsewhere.edges.map((e) => e.node)).toContainEqual({
      path: "ex:elsewhere",
      property: null,
    });
    expect(report.none.edges).toEqual([]);
    // A focus the schema does not serve has no field to point at.
    expect(report.ghost.edges.map((e) => e.node)).toEqual([
      { path: "ex:elsewhere", property: null },
    ]);
    expect(report.other).toBe(4);
    const card = report.shapes.find(
      (s) => s.shape === "http://example.org/CardShape",
    );
    expect(card).toEqual({
      shape: "http://example.org/CardShape",
      nodeShape: null,
      severity: "VIOLATION",
      targets: [
        { kind: "node", value: "http://example.org/card" },
        { kind: "explicit", value: "http://example.org/CardShape" },
      ],
    });
    const tier = report.shapes.find((s) => s.severity === "OTHER");
    expect(tier?.nodeShape).toBe("http://example.org/TierShape");
    expect(tier?.targets).toContainEqual({
      kind: "subjectsOf",
      value: "http://example.org/tier",
    });
    expect(data.block).toEqual({ parts: [{ _meta: { violations: [] } }] });
  });
});
