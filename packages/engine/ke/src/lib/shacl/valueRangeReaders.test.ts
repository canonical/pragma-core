import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

/** Validates the values 1, 2, 3 and "x" of ex:a against one range constraint. */
async function failingValues(constraint: string): Promise<string[]> {
  const report = await validateTurtle(`
    ex:a ex:p 1, 2, 3, "x" .
    ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; ${constraint} ] .`);
  return report.results.map((result) => String(result.value?.value)).sort();
}

describe("valueRangeReaders", () => {
  it("readMinExclusive fails values not above the bound, and incomparable ones", async () => {
    expect(await failingValues("sh:minExclusive 2")).toEqual(["1", "2", "x"]);
  });

  it("readMinInclusive fails values below the bound", async () => {
    expect(await failingValues("sh:minInclusive 2")).toEqual(["1", "x"]);
  });

  it("readMaxExclusive fails values not below the bound", async () => {
    expect(await failingValues("sh:maxExclusive 2")).toEqual(["2", "3", "x"]);
  });

  it("readMaxInclusive fails values above the bound", async () => {
    expect(await failingValues("sh:maxInclusive 2")).toEqual(["3", "x"]);
  });
});
