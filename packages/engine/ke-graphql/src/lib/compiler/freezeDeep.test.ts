import { describe, expect, it } from "vitest";
import freezeDeep from "./freezeDeep.js";

describe("freezeDeep", () => {
  it("freezes the value and every object and array it holds", () => {
    const value = freezeDeep({ names: ["a"], nested: { flag: true } });

    expect(() => {
      (value as { added?: boolean }).added = true;
    }).toThrow(TypeError);
    expect(() => (value.names as string[]).push("b")).toThrow(TypeError);
    expect(() => {
      (value.nested as { flag: boolean }).flag = false;
    }).toThrow(TypeError);
  });

  it("gives back a value that is not an object as it is", () => {
    expect(freezeDeep("text")).toBe("text");
    expect(freezeDeep(null)).toBeNull();
  });
});
