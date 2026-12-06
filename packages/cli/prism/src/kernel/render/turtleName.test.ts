import { describe, expect, it } from "vitest";
import readTriples from "../../testing/helpers/readTriples.js";
import turtleName from "./turtleName.js";

const EX = "https://example.com/";
const PREFIXES = { ex: EX, "ex-sub.v1": `${EX}sub/` };

/** Write `iri` as a subject, parse it back, and return the subject read. */
async function roundTrip(iri: string): Promise<string | undefined> {
  const header = Object.entries(PREFIXES)
    .map(([prefix, namespace]) => `@prefix ${prefix}: <${namespace}> .`)
    .join("\n");
  const triples = await readTriples(
    `${header}\n${turtleName(iri, PREFIXES)} <${EX}p> "x" .`,
  );
  return triples.at(0)?.split(" ").at(0);
}

describe("turtleName", () => {
  it("writes a plain local part as it is", () => {
    expect(turtleName(`${EX}Product`, PREFIXES)).toBe("ex:Product");
  });

  it("uses the longest matching namespace", () => {
    expect(turtleName(`${EX}sub/thing`, PREFIXES)).toBe("ex-sub.v1:thing");
  });

  it("escapes the characters the grammar allows behind a backslash", () => {
    expect(turtleName(`${EX}product/anbox`, PREFIXES)).toBe(
      "ex:product\\/anbox",
    );
    expect(turtleName(`${EX}a#b`, PREFIXES)).toBe("ex:a\\#b");
    expect(turtleName(`${EX}end.`, PREFIXES)).toBe("ex:end\\.");
    expect(turtleName(`${EX}-lead`, PREFIXES)).toBe("ex:\\-lead");
    expect(turtleName(`${EX}a.b`, PREFIXES)).toBe("ex:a.b");
  });

  it("keeps percent-encoding verbatim", () => {
    expect(turtleName(`${EX}a%20b`, PREFIXES)).toBe("ex:a%20b");
  });

  it("keeps a leading digit and letters outside ASCII", () => {
    expect(turtleName(`${EX}1st`, PREFIXES)).toBe("ex:1st");
    expect(turtleName(`${EX}café`, PREFIXES)).toBe("ex:café");
  });

  it("falls back to the full IRI when no escape can save the local part", () => {
    expect(turtleName(`${EX}a×b`, PREFIXES)).toBe(`<${EX}a×b>`);
    expect(turtleName(`${EX}a b`, PREFIXES)).toBe(`<${EX}a\\u0020b>`);
  });

  it("falls back to the full IRI when no namespace matches", () => {
    expect(turtleName("urn:x:y", PREFIXES)).toBe("<urn:x:y>");
  });

  it("falls back to the full IRI when the prefix label is not a Turtle prefix", () => {
    expect(turtleName(`${EX}x`, { "1bad": EX })).toBe(`<${EX}x>`);
  });

  it.each([
    ["a slash", `${EX}product/anbox`],
    ["a hash", `${EX}a#b`],
    ["a trailing dot", `${EX}end.`],
    ["a leading dot", `${EX}.hidden`],
    ["a leading hyphen", `${EX}-lead`],
    ["percent-encoding", `${EX}a%20b`],
    ["an encoded space and reserved characters", `${EX}a%20b?c=d&e`],
    ["a leading digit", `${EX}1st`],
    ["letters outside ASCII", `${EX}café/naïve`],
    ["a character with no escape", `${EX}a×b`],
    ["a nested namespace", `${EX}sub/x(y)`],
  ])(
    "writes a name with %s that parses back to the same IRI",
    async (_, iri) => {
      expect(await roundTrip(iri)).toBe(`<${iri}>`);
    },
  );
});
