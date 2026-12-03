import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

/** The failing values of ex:a for one pair constraint on ex:p. */
async function failingValues(
  data: string,
  constraint: string,
  profile?: "shacl-1.0",
) {
  const report = await validateTurtle(
    `ex:a ${data} .
     ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; ${constraint} ] .`,
    { profile },
  );
  return report.results.map((result) => String(result.value?.value)).sort();
}

describe("pairReaders", () => {
  it("readEquals reports values on either side only", async () => {
    expect(
      await failingValues("ex:p 1, 2 ; ex:q 2, 3", "sh:equals ex:q"),
    ).toEqual(["1", "3"]);
  });

  it("readEquals compares a node shape's focus node with the other values", async () => {
    const report = await validateTurtle(`
      ex:a ex:q ex:a, ex:b . ex:s sh:targetNode ex:a ; sh:equals ex:q .`);
    expect(report.results.map((result) => result.value?.value)).toEqual([
      "http://example.org/b",
    ]);
  });

  it("readDisjoint reports values shared with the other path", async () => {
    expect(
      await failingValues("ex:p 1, 2 ; ex:q 2, 3", "sh:disjoint ex:q"),
    ).toEqual(["2"]);
  });

  it("readLessThan and readLessThanOrEquals report each failing pair", async () => {
    expect(
      await failingValues("ex:p 2 ; ex:q 2, 1", "sh:lessThan ex:q"),
    ).toEqual(["2", "2"]);
    expect(
      await failingValues("ex:p 2 ; ex:q 2, 1", "sh:lessThanOrEquals ex:q"),
    ).toEqual(["2"]);
  });

  it("readSubsetOf reports values the other path lacks, through a path", async () => {
    expect(
      await failingValues(
        "ex:p 1, 2 ; ex:r [ ex:q 1 ]",
        "sh:subsetOf ( ex:r ex:q )",
      ),
    ).toEqual(["2"]);
  });

  it("refuses a path as the other side under SHACL 1.0", async () => {
    await expect(
      failingValues("ex:p 1", "sh:equals ( ex:r ex:q )", "shacl-1.0"),
    ).rejects.toThrow("must be an IRI");
  });
});
