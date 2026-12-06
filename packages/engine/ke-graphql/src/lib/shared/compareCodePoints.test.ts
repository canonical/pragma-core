import { describe, expect, it } from "vitest";
import compareCodePoints from "./compareCodePoints.js";

describe("compareCodePoints", () => {
  it("orders by the first character that differs", () => {
    expect(compareCodePoints("ab", "ac")).toBeLessThan(0);
    expect(compareCodePoints("b", "a")).toBeGreaterThan(0);
  });

  it("answers zero for equal strings", () => {
    expect(compareCodePoints("same", "same")).toBe(0);
  });

  it("puts a prefix first", () => {
    expect(compareCodePoints("item", "item 1")).toBeLessThan(0);
    expect(compareCodePoints("item 1", "item")).toBeGreaterThan(0);
  });

  it("puts a character beyond U+FFFF after one below it, unlike code units", () => {
    const astral = "\u{1F600}";
    const high = "\u{FF5E}";
    expect(astral < high).toBe(true);
    expect(compareCodePoints(astral, high)).toBeGreaterThan(0);
    expect([astral, high].sort(compareCodePoints)).toEqual([high, astral]);
  });

  it("steps over a matching surrogate pair to the next character", () => {
    expect(compareCodePoints("\u{1F600}a", "\u{1F600}b")).toBeLessThan(0);
  });
});
