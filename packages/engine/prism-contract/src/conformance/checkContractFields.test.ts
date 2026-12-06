import { describe, expect, it } from "vitest";
import { checkContractFields } from "./checkContractFields.js";

const SAMPLE = {
  node: "urn:n",
  prefix: "p",
  ontologyClass: "p:C",
  ontologyProperty: "p:q",
  field: "f",
  search: "s",
};

describe("checkContractFields", () => {
  it("reports the provider's errors, and every root that found nothing", async () => {
    let asked = "";
    const failures = await checkContractFields(async (source) => {
      asked = source;
      return { errors: [{ message: "Cannot query field" }], data: null };
    }, SAMPLE);
    expect(failures).toEqual([
      "Cannot query field",
      "Query.node found nothing for the sample",
      "Query.ontology found nothing for the sample",
      "Query.ontologyClass found nothing for the sample",
      "Query.ontologyProperty found nothing for the sample",
      "Query.search found nothing for the sample",
    ]);
    // The sample reaches the operation as literal arguments.
    expect(asked).toContain('node(id: "urn:n")');
    expect(asked).toContain('field(name: "f")');
    expect(asked).toContain('search(text: "s")');
    expect(asked).toContain("slots {");
  });
});
