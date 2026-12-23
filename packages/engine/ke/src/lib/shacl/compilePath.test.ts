import { describe, expect, it } from "vitest";
import compilePath from "./compilePath.js";

const p = { kind: "predicate" as const, iri: "http://ex/p" };

describe("compilePath", () => {
  it("compiles every kind of path", () => {
    expect(compilePath(p)).toBe("<http://ex/p>");
    expect(compilePath({ kind: "inverse", path: p })).toBe("^(<http://ex/p>)");
    expect(compilePath({ kind: "sequence", paths: [p, p] })).toBe(
      "(<http://ex/p>/<http://ex/p>)",
    );
    expect(compilePath({ kind: "alternative", paths: [p, p] })).toBe(
      "(<http://ex/p>|<http://ex/p>)",
    );
    expect(compilePath({ kind: "zeroOrMore", path: p })).toBe(
      "(<http://ex/p>)*",
    );
    expect(compilePath({ kind: "oneOrMore", path: p })).toBe(
      "(<http://ex/p>)+",
    );
    expect(compilePath({ kind: "zeroOrOne", path: p })).toBe(
      "(<http://ex/p>)?",
    );
  });
});
