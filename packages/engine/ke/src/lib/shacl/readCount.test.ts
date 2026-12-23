import { describe, expect, it } from "vitest";
import readCount from "./readCount.js";

describe("readCount", () => {
  it("reads non-negative integers", () => {
    expect(readCount({ termType: "Literal", value: "3" })).toBe(3);
  });

  it("refuses other values", () => {
    for (const value of ["-1", "1.5", "x"]) {
      expect(() => readCount({ termType: "Literal", value })).toThrow(
        "non-negative integer",
      );
    }
    expect(() => readCount({ termType: "NamedNode", value: "1" })).toThrow(
      "non-negative integer",
    );
  });
});
