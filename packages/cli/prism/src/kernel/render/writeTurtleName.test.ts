import { describe, expect, it } from "vitest";
import readTriples from "../../testing/helpers/readTriples.js";
import writeTurtleName from "./writeTurtleName.js";

const EX = "https://example.com/";
const PREFIXES = { ex: EX, "ex-sub.v1": `${EX}sub/` };

/** Write `iri` as a subject, parse it back, and return the subject read. */
async function roundTrip(iri: string): Promise<string | undefined> {
  const header = Object.entries(PREFIXES)
    .map(([prefix, namespace]) => `@prefix ${prefix}: <${namespace}> .`)
    .join("\n");
  const triples = await readTriples(
    `${header}\n${writeTurtleName(iri, PREFIXES).name} <${EX}p> "x" .`,
  );
  return triples.at(0)?.split(" ").at(0);
}

describe("writeTurtleName", () => {
  it("writes a plain local part as it is", () => {
    expect(writeTurtleName(`${EX}Product`, PREFIXES).name).toBe("ex:Product");
  });

  it("uses the longest matching namespace", () => {
    expect(writeTurtleName(`${EX}sub/thing`, PREFIXES).name).toBe(
      "ex-sub.v1:thing",
    );
  });

  it("escapes the characters the grammar allows behind a backslash", () => {
    expect(writeTurtleName(`${EX}menu/lunch`, PREFIXES).name).toBe(
      "ex:menu\\/lunch",
    );
    expect(writeTurtleName(`${EX}a#b`, PREFIXES).name).toBe("ex:a\\#b");
    expect(writeTurtleName(`${EX}end.`, PREFIXES).name).toBe("ex:end\\.");
    expect(writeTurtleName(`${EX}-lead`, PREFIXES).name).toBe("ex:\\-lead");
    expect(writeTurtleName(`${EX}a.b`, PREFIXES).name).toBe("ex:a.b");
  });

  it("keeps percent-encoding verbatim", () => {
    expect(writeTurtleName(`${EX}a%20b`, PREFIXES).name).toBe("ex:a%20b");
  });

  it("keeps a leading digit and letters outside ASCII", () => {
    expect(writeTurtleName(`${EX}1st`, PREFIXES).name).toBe("ex:1st");
    expect(writeTurtleName(`${EX}café`, PREFIXES).name).toBe("ex:café");
  });

  it("falls back to the full IRI when no escape can save the local part", () => {
    expect(writeTurtleName(`${EX}a×b`, PREFIXES).name).toBe(`<${EX}a×b>`);
    expect(writeTurtleName(`${EX}a b`, PREFIXES).name).toBe(`<${EX}a\\u0020b>`);
  });

  it("reports the prefix a prefixed name uses, and none for an IRI", () => {
    expect(writeTurtleName(`${EX}a`, PREFIXES)).toEqual({
      name: "ex:a",
      prefix: "ex",
    });
    expect(writeTurtleName(`${EX}a`, { "": EX })).toEqual({
      name: ":a",
      prefix: "",
    });
    expect(writeTurtleName(`${EX}a×b`, PREFIXES)).toEqual({
      name: `<${EX}a×b>`,
    });
  });

  it("falls back to the full IRI when no namespace matches", () => {
    expect(writeTurtleName("urn:x:y", PREFIXES).name).toBe("<urn:x:y>");
  });

  it("falls back to the full IRI when the prefix label is not a Turtle prefix", () => {
    expect(writeTurtleName(`${EX}x`, { "1bad": EX }).name).toBe(`<${EX}x>`);
  });

  it.each([
    ["a slash", `${EX}menu/lunch`],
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
