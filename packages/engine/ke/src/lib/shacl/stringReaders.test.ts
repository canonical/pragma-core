import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

/** The values of ex:a that fail one constraint on ex:p. */
async function failingValues(
  data: string,
  constraint: string,
): Promise<string[]> {
  const report = await validateTurtle(`
    ex:a ex:p ${data} .
    ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; ${constraint} ] .`);
  return report.results.map((result) => String(result.value?.value)).sort();
}

describe("stringReaders", () => {
  it("readMinLength fails short strings and blank nodes", async () => {
    expect(
      await failingValues(`"ab", "abc", []`, "sh:minLength 3"),
    ).toHaveLength(2);
  });

  it("readMaxLength fails long strings and blank nodes", async () => {
    expect(
      await failingValues(`"ab", "abcd", []`, "sh:maxLength 3"),
    ).toHaveLength(2);
  });

  it("refuses a length that is not a non-negative integer", async () => {
    await expect(failingValues(`"a"`, `sh:minLength "x"`)).rejects.toThrow(
      "non-negative integer",
    );
    await expect(failingValues(`"a"`, "sh:minLength ex:x")).rejects.toThrow(
      "non-negative integer",
    );
  });

  it("readPattern matches the string form, with flags", async () => {
    expect(await failingValues(`"Abc", "xyz"`, `sh:pattern "^a"`)).toEqual([
      "Abc",
      "xyz",
    ]);
    expect(
      await failingValues(`"Abc", "xyz"`, `sh:pattern "^a" ; sh:flags "i"`),
    ).toEqual(["xyz"]);
  });

  it("readSingleLine fails literals with line breaks only when true", async () => {
    expect(
      await failingValues(
        `"one", "two\\nlines", "form\\ffeed"`,
        "sh:singleLine true",
      ),
    ).toEqual(["form\ffeed", "two\nlines"]);
    expect(await failingValues(`"two\\nlines"`, "sh:singleLine false")).toEqual(
      [],
    );
  });

  it("readLanguageIn fails literals outside the languages", async () => {
    expect(
      await failingValues(
        `"a"@en-GB, "b"@fr, "c", ex:x`,
        `sh:languageIn ( "en" )`,
      ),
    ).toEqual(["b", "c", "http://example.org/x"]);
    expect(await failingValues(`"a"@en`, "sh:languageIn ()")).toEqual(["a"]);
    await expect(failingValues(`"a"`, `sh:languageIn "en"`)).rejects.toThrow(
      "needs a list",
    );
  });

  it("readUniqueLang reports each shared language tag once", async () => {
    const report = await validateTurtle(`
      ex:a ex:p "a"@en, "b"@en, "c"@fr, "d"@fr, "e", "f", "g"@de .
      ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:uniqueLang true ] .`);
    expect(report.results).toHaveLength(2);
    expect(report.results.every((result) => result.value === undefined)).toBe(
      true,
    );
    expect(
      await failingValues(`"a"@en, "b"@en`, "sh:uniqueLang false"),
    ).toEqual([]);
  });
});
