import { describe, expect, it } from "vitest";
import createCheckFormatters from "./createCheckFormatters.js";
import type { CheckData } from "./types.js";

const DATA: CheckData = {
  passed: false,
  failures: 4,
  warnings: 0,
  steps: [
    {
      id: "servings",
      status: "fail",
      summary: "2 file(s) checked",
      findings: [
        {
          severity: "failure",
          message: "states no servings",
          rule: "card.servings",
          file: "a.card",
          line: 3,
          column: 9,
        },
        { severity: "warning", message: "serves nobody", file: "b.card" },
        { severity: "failure", message: "stopped", rule: "path.limit" },
      ],
      omitted: 3,
    },
  ],
};

describe("createCheckFormatters", () => {
  const formatters = createCheckFormatters("check servings");

  it("heads plain output with the command and counts what it left out", () => {
    const plain = formatters.plain(DATA);
    expect(plain).toContain("check servings");
    expect(plain).toContain("a.card:3:9: states no servings (card.servings)");
    expect(plain).toContain("and 3 more finding(s), not listed");
  });

  it("heads Markdown with the command and counts what it left out", () => {
    expect(formatters.llm(DATA)).toBe(
      [
        "## Check servings",
        "",
        "- ✗ **servings**: 2 file(s) checked",
        "  - a.card:3:9: states no servings (card.servings)",
        "  - stopped (path.limit)",
        "  - warning: b.card: serves nobody",
        "  - and 3 more finding(s)",
        "",
        "_4 failure(s), 0 warning(s)_",
      ].join("\n"),
    );
  });

  it("fails the data that has a failure", () => {
    expect(formatters.failed?.(DATA)).toBe(true);
    expect(formatters.failed?.({ ...DATA, passed: true })).toBe(false);
  });
});
