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

  it("shares no object with what it is given, and cannot be written to", () => {
    const given = structuredClone(GIVEN);
    const resolved = resolveSchemaOptions(given);

    given.mappings["ex:count"] = { graphqlName: "total" };
    (given.nonNullOverrides.Thing as string[]).push("count");
    given.standardVocabFields.Thing = {};

    expect(resolved).toEqual(GIVEN);
    expect(() => {
      (resolved as SchemaOptions).relay = true;
    }).toThrow(TypeError);
    expect(() =>
      (resolved.nonNullOverrides.Thing as string[]).push("count"),
    ).toThrow(TypeError);
  });

  it.each(["mappings", "nonNullOverrides", "standardVocabFields"] as const)(
    "refuses %s that hold a function, and names the option",
    (name) => {
      const untyped = { [name]: { Thing: { read: () => "" } } };

      expect(() => resolveSchemaOptions(untyped as SchemaOptions)).toThrow(
        `ke-graphql: the schema option \`${name}\` must be plain data, and holds a value that is not (DataCloneError: () => "" could not be cloned.) — give it objects, arrays, strings and booleans only: a compile keeps a copy of its schema options, and an extraction artifact stores them as JSON`,
      );
    },
  );

  it("leaves out an option that shapes no schema", () => {
    const untyped: SchemaOptions = JSON.parse('{ "loaderCache": "process" }');

    expect(resolveSchemaOptions(untyped)).toEqual(resolveSchemaOptions({}));
  });
});
