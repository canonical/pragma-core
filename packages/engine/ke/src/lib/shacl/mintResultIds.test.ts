import { describe, expect, it } from "vitest";
import type { ValidationResult } from "../types.js";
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

/** The ids given to the results of a run, in report order. */
const idsOf = async (results: ValidationResult[]) =>
  (
    await mintResultIds({ conforms: false, results, profile: "shacl-1.2" })
  ).results.map(({ id }) => id);

describe("mintResultIds", () => {
  it("gives a result, and results that differ only in a blank node, these ids", async () => {
    // The ids are stored by whoever reads them, so they are held as written:
    // a change here changes the id of every result of every graph.
    expect(
      await idsOf([
        result(),
        result({
          focus: { termType: "BlankNode", value: "b0" },
          value: { termType: "Literal", value: "né", language: "fr" },
          sourceConstraint: { termType: "NamedNode", value: `${EX}c` },
          messages: [{ termType: "Literal", value: "Trop peu" }],
        }),
        result({
          focus: { termType: "BlankNode", value: "b1" },
          value: { termType: "Literal", value: "né", language: "fr" },
          sourceConstraint: { termType: "NamedNode", value: `${EX}c` },
          messages: [{ termType: "Literal", value: "Trop peu" }],
        }),
      ]),
    ).toEqual([
      "urn:ke:validation#result-7adeebbb5fde4cd300672cbb5db08090",
      "urn:ke:validation#result-ee6bd19de11a162d807fbb0bc574127c",
      "urn:ke:validation#result-ee6bd19de11a162d807fbb0bc574127c-1",
    ]);
  });

  it("keeps the report and its results as they are, beside the ids", async () => {
    const run = {
      conforms: false,
      results: [result()],
      profile: "shacl-1.2" as const,
    };
    const minted = await mintResultIds(run);
    expect(minted).toEqual({
      ...run,
      results: [{ ...result(), id: minted.results[0]?.id }],
    });
  });
});
