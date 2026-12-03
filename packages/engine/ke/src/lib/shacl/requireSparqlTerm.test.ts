import { describe, expect, it } from "vitest";
import createCompileScope from "../../../testing/createCompileScope.js";
import requireSparqlTerm from "./requireSparqlTerm.js";

describe("requireSparqlTerm", () => {
  it("returns the SPARQL form of an IRI or literal", () => {
    expect(
      requireSparqlTerm(createCompileScope(), {
        termType: "NamedNode",
        value: "http://ex/a",
      }),
    ).toBe("<http://ex/a>");
  });

  it("refuses a blank node", () => {
    expect(() =>
      requireSparqlTerm(createCompileScope(), {
        termType: "BlankNode",
        value: "b",
      }),
    ).toThrow("_:b cannot be compared");
  });
});
