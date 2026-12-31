import { describe, expect, it } from "vitest";
import resolveSchemaOptions from "./resolveSchemaOptions.js";
import type { SchemaOptions } from "./types.js";

/** Every schema option, with a value that is not its default. */
const GIVEN: Required<SchemaOptions> = {
  mappings: { "ex:name": { graphqlName: "title" } },
  relay: false,
  incremental: true,
  nonNullOverrides: { Thing: ["name"] },
  mode: "explicit",
  prefixing: "all",
  validationReport: false,
  provider: "library",
  revision: "a1b2c3d",
  standardVocabFields: {
    Thing: { "http://www.w3.org/2000/01/rdf-schema#label": "label" },
  },
};

describe("resolveSchemaOptions", () => {
  it("states the default of every option that is not given", () => {
    expect(resolveSchemaOptions({})).toEqual({
      mappings: {},
      relay: true,
      incremental: false,
      nonNullOverrides: {},
      mode: "annotated",
      prefixing: "none",
      validationReport: true,
      provider: "unknown",
      revision: "0",
      standardVocabFields: {},
    });
  });

  it("keeps every option that is given", () => {
    expect(resolveSchemaOptions(GIVEN)).toEqual(GIVEN);
  });

  it("leaves out an option that shapes no schema", () => {
    const untyped: SchemaOptions = JSON.parse('{ "loaderCache": "process" }');

    expect(resolveSchemaOptions(untyped)).toEqual(resolveSchemaOptions({}));
  });
});
