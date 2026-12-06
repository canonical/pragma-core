import { describe, expect, it } from "vitest";
import { deepBlock, deepFlow, MINIMAL } from "../../testing/fixtures.js";
import { MAX_FLOW_DEPTH, MAX_INDENT } from "./constants.js";
import findTooDeepNesting from "./findTooDeepNesting.js";

describe("findTooDeepNesting", () => {
  it("finds nothing in an ordinary anatomy", () => {
    expect(findTooDeepNesting(MINIMAL)).toBeUndefined();
    expect(findTooDeepNesting(deepFlow(MAX_FLOW_DEPTH))).toBeUndefined();
  });

  it("finds the first bracket past the flow bound", () => {
    expect(findTooDeepNesting(deepFlow(MAX_FLOW_DEPTH + 1))).toBe(
      "node: ".length + MAX_FLOW_DEPTH,
    );
  });

  it("finds the first column past the indentation bound, compact dashes counted", () => {
    expect(findTooDeepNesting(deepBlock(200))).toBeDefined();
    expect(findTooDeepNesting(`${"- ".repeat(MAX_INDENT)}x\n`)).toBe(
      MAX_INDENT,
    );
  });

  it("does not count brackets in quoted scalars or comments", () => {
    const brackets = "[".repeat(MAX_FLOW_DEPTH + 1);
    expect(
      findTooDeepNesting(
        `a: "${brackets}"\nb: '${brackets}'\n# ${brackets}\nc: [[x]]\n`,
      ),
    ).toBeUndefined();
  });

  it("refuses a 500,000-deep document in one cheap pass", () => {
    const started = performance.now();
    expect(findTooDeepNesting(deepFlow(500_000))).toBeDefined();
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
