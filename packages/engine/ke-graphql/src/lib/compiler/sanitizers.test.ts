import { describe, expect, it } from "vitest";
import { sanitizeGraphQLName, sanitizePrefixComponent } from "./sanitizers.js";

describe("sanitizeGraphQLName", () => {
  it("replaces illegal characters and guards leading digits", () => {
    expect(sanitizeGraphQLName("My-Class")).toBe("My_Class");
    expect(sanitizeGraphQLName("has.thing")).toBe("has_thing");
    expect(sanitizeGraphQLName("3d")).toBe("_3d");
    expect(sanitizeGraphQLName("")).toBe("_");
    expect(sanitizeGraphQLName("fine_Name0")).toBe("fine_Name0");
  });

  it("collapses the introspection-reserved leading underscore run", () => {
    // "__typename" is lexically legal, so only validateSchema rejects it —
    // the sanitizer must catch it here or the compile dies at C003 with a
    // message naming neither the term nor its IRI.
    expect(sanitizeGraphQLName("__typename")).toBe("_typename");
    expect(sanitizeGraphQLName("__Foo")).toBe("_Foo");
    expect(sanitizeGraphQLName("___x")).toBe("_x");
    // A single leading underscore is legal and must survive untouched.
    expect(sanitizeGraphQLName("_meta")).toBe("_meta");
    expect(sanitizeGraphQLName("_")).toBe("_");
    // The reserved run can also be MINTED by the illegal-character pass.
    expect(sanitizeGraphQLName("--x")).toBe("_x");
  });
});

describe("sanitizePrefixComponent", () => {
  it("camel-joins segments split on GraphQL-illegal characters", () => {
    expect(sanitizePrefixComponent("ds-global")).toBe("dsGlobal");
    expect(sanitizePrefixComponent("ds.v2")).toBe("dsV2");
    expect(sanitizePrefixComponent("a-b-c")).toBe("aBC");
  });

  it("passes an already-legal prefix through unchanged", () => {
    expect(sanitizePrefixComponent("ds")).toBe("ds");
    expect(sanitizePrefixComponent("anatomy_v2")).toBe("anatomy_v2");
  });

  it("sanitizes the residue camel-joining cannot fix", () => {
    expect(sanitizePrefixComponent("3d")).toBe("_3d"); // digit-leading
    expect(sanitizePrefixComponent("---")).toBe("_"); // no legal characters
    expect(sanitizePrefixComponent("")).toBe("_"); // empty
  });
});
