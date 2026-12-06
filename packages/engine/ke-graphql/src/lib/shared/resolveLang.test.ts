import { describe, expect, it } from "vitest";
import resolveLang from "./resolveLang.js";

describe("resolveLang", () => {
  it("answers the default for a null or omitted language", () => {
    expect(resolveLang({})).toBe("en");
    expect(resolveLang({ lang: null })).toBe("en");
  });

  it("answers a language tag as given", () => {
    expect(resolveLang({ lang: "fr" })).toBe("fr");
    expect(resolveLang({ lang: "zh-Hant-TW" })).toBe("zh-Hant-TW");
  });

  it("refuses a value that is not a language tag, or one over 35 characters", () => {
    for (const lang of [
      "",
      "en us",
      "e_n",
      "-en",
      "a".repeat(36),
      "x".repeat(900_000),
    ]) {
      expect(() => resolveLang({ lang })).toThrow(
        'Argument "lang" must be a language tag of at most 35 characters',
      );
    }
  });
});
