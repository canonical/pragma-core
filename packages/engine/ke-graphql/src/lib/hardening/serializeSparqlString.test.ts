import { describe, expect, it } from "vitest";
import serializeSparqlString from "./serializeSparqlString.js";

describe("serializeSparqlString", () => {
  it("quotes a plain value as it is", () => {
    expect(serializeSparqlString("Heading 2")).toBe('"Heading 2"');
  });

  it("escapes backslashes, quotes, line feeds and carriage returns", () => {
    expect(serializeSparqlString('a\\b"c\nd\re')).toBe('"a\\\\b\\"c\\nd\\re"');
  });

  it("leaves syntax and \\u sequences of the value as data", () => {
    expect(serializeSparqlString("\\u0022) } UNION {")).toBe(
      '"\\\\u0022) } UNION {"',
    );
  });
});
