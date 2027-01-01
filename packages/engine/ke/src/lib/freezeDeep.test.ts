import { describe, expect, it } from "vitest";
import freezeDeep from "./freezeDeep.js";

describe("freezeDeep", () => {
  it("freezes the value and every object and array it holds", () => {
    const value = freezeDeep({
      name: "run",
      results: [{ focus: { value: "a" }, messages: ["one"] }],
    });

    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.results)).toBe(true);
    expect(Object.isFrozen(value.results[0])).toBe(true);
    expect(Object.isFrozen(value.results[0]?.focus)).toBe(true);
    expect(Object.isFrozen(value.results[0]?.messages)).toBe(true);
  });

  it("makes a write to any part throw", () => {
    const value = freezeDeep({ results: [{ focus: { value: "a" } }] });

    expect(() => {
      value.results.push({ focus: { value: "b" } });
    }).toThrow(TypeError);
    expect(() => {
      (value.results[0] as { focus: { value: string } }).focus.value = "b";
    }).toThrow(TypeError);
  });

  it("returns the value it was given", () => {
    const value = { results: [] };

    expect(freezeDeep(value)).toBe(value);
  });

  it("returns what is not an object as it is", () => {
    expect(freezeDeep("text")).toBe("text");
    expect(freezeDeep(undefined)).toBeUndefined();
    expect(freezeDeep(null)).toBeNull();
  });
});
