import { describe, expect, it } from "vitest";
import { CHECK_BOUNDS, CHECK_NAME, RESERVED_CHECK_NAMES } from "./constants.js";

describe("CHECK_BOUNDS", () => {
  it("states the bounds every declared check runs within", () => {
    expect(CHECK_BOUNDS).toEqual({
      fileBytes: 1048576,
      totalBytes: 16777216,
      files: 1000,
      entries: 10000,
      depth: 32,
      findings: 100,
      messageLength: 1000,
      memoryMb: 256,
      deadline: 30000,
    });
  });
});

describe("CHECK_NAME", () => {
  it("matches lowercase words joined by hyphens only", () => {
    expect(["a", "shelf-life", "v2"].every((n) => CHECK_NAME.test(n))).toBe(
      true,
    );
    expect(
      ["", "a b", "A", "-a", "a-", "a--b"].some((n) => CHECK_NAME.test(n)),
    ).toBe(false);
  });
});

describe("RESERVED_CHECK_NAMES", () => {
  it("reserves the check command's own name", () => {
    expect(RESERVED_CHECK_NAMES).toEqual(["check"]);
  });
});
