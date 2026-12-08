import { describe, expect, it } from "vitest";
import { maxSatisfying, parseRange, satisfies } from "./range.js";

describe("versions and ranges", () => {
  it.each([
    ["1.2.3", "1.2.3", true],
    ["1.2.4", "1.2.3", false],
    ["1.9.0", "^1.2.3", true],
    ["2.0.0", "^1.2.3", false],
    ["0.2.9", "^0.2.1", true],
    ["0.3.0", "^0.2.1", false],
    ["0.0.4", "^0.0.3", false],
    ["1.2.9", "~1.2.3", true],
    ["1.3.0", "~1.2.3", false],
    ["9.0.0", ">=1.2.3", true],
    ["1.2.2", ">=1.2.3", false],
    ["3.1.4", "*", true],
    ["2.0.0-rc.1", "^1.0.0", false],
    ["2.0.0-rc.1", "*", false],
    ["2.0.0-rc.1", "2.0.0-rc.1", true],
  ])("%s satisfies %s: %s", (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  it("parses only the five forms", () => {
    expect(parseRange("latest")).toBeUndefined();
    expect(parseRange("1.x")).toBeUndefined();
    expect(parseRange("^1.0.0 || ^2.0.0")).toBeUndefined();
  });

  it("picks the newest satisfying release", () => {
    expect(
      maxSatisfying(
        ["1.0.0", "1.4.0", "1.10.0", "2.0.0", "1.11.0-rc.1"],
        "^1.0.0",
      ),
    ).toBe("1.10.0");
    expect(maxSatisfying(["1.0.0"], "^2.0.0")).toBeUndefined();
  });
});
