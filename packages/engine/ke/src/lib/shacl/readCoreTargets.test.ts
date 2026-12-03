import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

describe("readCoreTargets", () => {
  it("selects node, class, subjects-of, objects-of and implicit class targets", async () => {
    const report = await validateTurtle(`
      ex:Sub rdfs:subClassOf ex:C . ex:b a ex:Sub . ex:c ex:p ex:d . ex:e a ex:Shape .
      ex:s sh:targetNode ex:a, "lit" ; sh:targetClass ex:C ; sh:targetSubjectsOf ex:p ;
        sh:targetObjectsOf ex:p ; sh:in () .
      ex:Shape a rdfs:Class, sh:NodeShape ; sh:in () .`);
    expect(report.results.map((result) => result.focus.value).sort()).toEqual([
      "http://example.org/a",
      "http://example.org/b",
      "http://example.org/c",
      "http://example.org/d",
      "http://example.org/e",
      "lit",
    ]);
  });

  it("cannot target a blank node by name", async () => {
    const report = await validateTurtle(`ex:s sh:targetNode [] ; sh:in () .`);
    expect(report.conforms).toBe(true);
  });
});
