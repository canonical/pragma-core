import { describe, expect, it } from "vitest";
import formatFinding from "./formatFinding.js";

describe("formatFinding", () => {
  it("spells the file, line, column and message", () => {
    expect(
      formatFinding({ file: "a.yaml", line: 4, column: 23, message: "bad" }),
    ).toBe("a.yaml:4:23: bad");
  });

  it("spells the file and message when the line is unknown", () => {
    expect(formatFinding({ file: "a.yaml", message: "bad" })).toBe(
      "a.yaml: bad",
    );
  });
});
