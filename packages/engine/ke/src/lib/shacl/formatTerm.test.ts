import { describe, expect, it } from "vitest";
import formatTerm from "./formatTerm.js";

describe("formatTerm", () => {
  it("wraps IRIs in angle brackets", () => {
    expect(formatTerm({ termType: "NamedNode", value: "http://ex/a" })).toBe(
      "<http://ex/a>",
    );
  });

  it("keeps blank node labels", () => {
    expect(formatTerm({ termType: "BlankNode", value: "b0" })).toBe("_:b0");
  });

  it("escapes plain literals", () => {
    expect(
      formatTerm({ termType: "Literal", value: 'a"b\\c\nd\re\tf\u000bg' }),
    ).toBe('"a\\"b\\\\c\\nd\\re\\tf\\u000bg"');
  });

  it("writes datatypes, languages and directions", () => {
    expect(
      formatTerm({ termType: "Literal", value: "4", datatype: "http://ex/dt" }),
    ).toBe('"4"^^<http://ex/dt>');
    expect(
      formatTerm({ termType: "Literal", value: "a", language: "en" }),
    ).toBe('"a"@en');
    expect(
      formatTerm({
        termType: "Literal",
        value: "a",
        language: "ar",
        direction: "rtl",
      }),
    ).toBe('"a"@ar--rtl');
  });
});
