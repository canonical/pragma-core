import { describe, expect, it } from "vitest";
import { compactName, expandName } from "./prefixedNames.js";

const EX = "https://example.com/";
const PREFIXES = { ex: EX, urn: `${EX}urn/`, "": `${EX}default/` };

describe("compactName", () => {
  it("writes the compacted name when it expands back to the IRI", () => {
    expect(compactName(`${EX}a/b`, PREFIXES)).toBe("ex:a/b");
    expect(compactName(`${EX}urn/isbn:1`, PREFIXES)).toBe("urn:isbn:1");
    expect(compactName(`${EX}default/x`, PREFIXES)).toBe(":x");
  });

  it("writes an IRI no namespace matches as itself", () => {
    expect(compactName("https://other.example/x", PREFIXES)).toBe(
      "https://other.example/x",
    );
  });

  it("writes an IRI that reads as a prefixed name in angle brackets", () => {
    expect(compactName("urn:isbn:1", PREFIXES)).toBe("<urn:isbn:1>");
  });
});

describe("expandName", () => {
  it.each([
    `${EX}a/b`,
    `${EX}urn/isbn:1`,
    `${EX}default/x`,
    "https://other.example/x",
    "urn:isbn:1",
  ])("turns the name compactName wrote for %s back into it", (iri) => {
    expect(expandName(compactName(iri, PREFIXES), PREFIXES)).toBe(iri);
  });
});
