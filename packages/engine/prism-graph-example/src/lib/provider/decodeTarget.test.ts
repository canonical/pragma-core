import { describe, expect, it } from "vitest";
import decodeTarget from "./decodeTarget.js";

describe("decodeTarget", () => {
  it("reads percent-escapes", () => {
    expect(decodeTarget("https%3A%2F%2Fx.example%2Fa")).toBe(
      "https://x.example/a",
    );
  });

  it("keeps a target with a broken escape as written", () => {
    expect(decodeTarget("%E0%A4%A")).toBe("%E0%A4%A");
  });
});
