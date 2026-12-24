import { describe, expect, it } from "vitest";
import type {
  Quad,
  ShaclPath,
  ValidationReport,
  ValidationResult,
} from "../types.js";
import createReportTriples from "./createReportTriples.js";
import formatTerm from "./formatTerm.js";
import mintResultIds from "./mintResultIds.js";

const EX = "http://example.org/";
const SH = "http://www.w3.org/ns/shacl#";

const result = (fields: Partial<ValidationResult> = {}): ValidationResult => ({
  focus: { termType: "NamedNode", value: `${EX}a` },
  path: { kind: "predicate", iri: `${EX}p` },
  component: `${SH}MinCountConstraintComponent`,
  severity: `${SH}Violation`,
  sourceShape: { termType: "BlankNode", value: "s0" },
  sourceShapeId: "urn:ke:shape:0",
  messages: [],
  ...fields,
});

const report = (results: ValidationResult[]): Promise<ValidationReport> =>
  mintResultIds({
    conforms: results.length === 0,
    results,
    profile: "shacl-1.2",
  });

const lines = (triples: Quad[]) =>
  triples.map(
    (t) =>
      `${formatTerm(t.subject)} ${formatTerm(t.predicate)} ${formatTerm(t.object)}`,
  );

describe("createReportTriples", () => {
  it("writes a conforming report as two triples", async () => {
    expect(lines(createReportTriples(await report([])))).toEqual([
      `<urn:ke:validation#report> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <${SH}ValidationReport>`,
      `<urn:ke:validation#report> <${SH}conforms> "true"^^<http://www.w3.org/2001/XMLSchema#boolean>`,
    ]);
  });

  it("writes each result in the SHACL results vocabulary, under a minted IRI", async () => {
    const triples = createReportTriples(
      await report([
        result({
          value: { termType: "Literal", value: "x" },
          sourceConstraint: { termType: "NamedNode", value: `${EX}c` },
          messages: [{ termType: "Literal", value: "m", language: "en" }],
        }),
      ]),
    );
    const resultNode = triples.find(
      (t) => t.predicate.value === `${SH}result`,
    )?.object;
    expect(resultNode?.value).toMatch(
      /^urn:ke:validation#result-[0-9a-f]{32}$/,
    );
    const about = Object.fromEntries(
      triples
        .filter((t) => t.subject.value === resultNode?.value)
        .map((t) => [
          t.predicate.value.replace(SH, "sh:"),
          formatTerm(t.object),
        ]),
    );
    expect(about).toEqual({
      "http://www.w3.org/1999/02/22-rdf-syntax-ns#type": `<${SH}ValidationResult>`,
      "sh:focusNode": `<${EX}a>`,
      "sh:resultPath": `<${EX}p>`,
      "sh:value": '"x"',
      "sh:sourceConstraintComponent": `<${SH}MinCountConstraintComponent>`,
      "sh:sourceShape": "_:s0",
      "urn:ke:validation#shape": "<urn:ke:shape:0>",
      "sh:sourceConstraint": `<${EX}c>`,
      "sh:resultSeverity": `<${SH}Violation>`,
      "sh:resultMessage": '"m"@en',
    });
  });

  it("gives the same triples for the same report, and keeps a result's IRI as others change", async () => {
    const a = result();
    const b = result({ focus: { termType: "NamedNode", value: `${EX}b` } });
    expect(lines(createReportTriples(await report([a, b])))).toEqual(
      lines(createReportTriples(await report([a, b]))),
    );
    const iriOf = (triples: Quad[], focus: string) =>
      triples.find(
        (t) =>
          t.predicate.value === `${SH}focusNode` && t.object.value === focus,
      )?.subject.value;
    expect(iriOf(createReportTriples(await report([a, b])), `${EX}a`)).toBe(
      iriOf(createReportTriples(await report([a])), `${EX}a`),
    );
  });

  it("tells identical results apart", async () => {
    const triples = createReportTriples(await report([result(), result()]));
    const nodes = triples
      .filter((t) => t.predicate.value === `${SH}result`)
      .map((t) => t.object.value);
    expect(new Set(nodes).size).toBe(2);
    expect(nodes[1]).toBe(`${nodes[0]}-1`);
  });

  it("writes complex paths as SHACL paths of blank nodes with stable labels", async () => {
    const p: ShaclPath = { kind: "predicate", iri: `${EX}p` };
    const q: ShaclPath = { kind: "predicate", iri: `${EX}q` };
    const pathOf = async (path: ShaclPath) => {
      const triples = createReportTriples(await report([result({ path })]));
      const root = triples.find((t) => t.predicate.value === `${SH}resultPath`)
        ?.object as Quad["object"];
      return {
        root,
        triples: lines(
          triples.filter((t) => t.subject.termType === "BlankNode"),
        ),
      };
    };
    const inverse = await pathOf({ kind: "inverse", path: p });
    expect(inverse.root.termType).toBe("BlankNode");
    expect(inverse.triples).toEqual([
      `${formatTerm(inverse.root)} <${SH}inversePath> <${EX}p>`,
    ]);
    const sequence = await pathOf({
      kind: "sequence",
      paths: [p, { kind: "zeroOrMore", path: q }],
    });
    expect(sequence.triples.join("\n")).toContain(
      `<${SH}zeroOrMorePath> <${EX}q>`,
    );
    expect(sequence.triples.join("\n")).toContain(
      "<http://www.w3.org/1999/02/22-rdf-syntax-ns#rest> <http://www.w3.org/1999/02/22-rdf-syntax-ns#nil>",
    );
    const alternative = await pathOf({ kind: "alternative", paths: [p, q] });
    expect(alternative.triples.join("\n")).toContain(`<${SH}alternativePath>`);
    for (const kind of ["oneOrMore", "zeroOrOne"] as const) {
      expect((await pathOf({ kind, path: p })).triples).toHaveLength(1);
    }
    expect((await pathOf({ kind: "inverse", path: p })).triples).toEqual(
      inverse.triples,
    );
  });

  it("says why a run could not complete", () => {
    const failed = createReportTriples({
      conforms: false,
      results: [],
      profile: "shacl-1.2",
      error: "SHACL: broken",
    });
    expect(lines(failed)).toContain(
      '<urn:ke:validation#report> <urn:ke:validation#error> "SHACL: broken"',
    );
  });

  it("mints result IRIs that ignore blank-node labels", async () => {
    const a = await report([
      result({ focus: { termType: "BlankNode", value: "x1" } }),
    ]);
    const b = await report([
      result({ focus: { termType: "BlankNode", value: "x2" } }),
    ]);
    expect(a.results[0]?.id).toBe(b.results[0]?.id);
    expect(
      (await report([result({ path: undefined })])).results[0]?.id,
    ).toMatch(/^urn:ke:validation#result-[0-9a-f]{32}$/);
  });

  it("leaves out the path of a result about the node itself", async () => {
    const triples = createReportTriples(
      await report([result({ path: undefined })]),
    );
    expect(triples.some((t) => t.predicate.value === `${SH}resultPath`)).toBe(
      false,
    );
  });
});
