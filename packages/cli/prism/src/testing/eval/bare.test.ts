/**
 * The stable eval cases, once, as the BARE distribution (`prism.conf.ts`):
 * the rest of the suite runs as the example, so without this bare prism's
 * own catalogue budget (`catalogueBudget`) would be enforced by nothing.
 */

import { describe, expect, it, vi } from "vitest";

describe("eval — the bare distribution's catalogue", () => {
  it("runs every stable case clean against bare prism's tools", async () => {
    // A fresh module graph, installed as bare prism before anything that
    // reads the distribution at load.
    vi.resetModules();
    const [{ installDistribution }, { distribution }] = await Promise.all([
      import("../../kernel/distribution/registry.js"),
      import("../../../prism.conf.js"),
    ]);
    installDistribution(distribution);
    const [
      { capabilities },
      { bootRuntime },
      { TEST_FLAGS },
      { projectMcp },
      { stableEvalCases },
      { runEvals },
    ] = await Promise.all([
      import("../../capabilities/index.js"),
      import("../../kernel/runtime/boot.js"),
      import("../helpers/projectCli.js"),
      import("../helpers/projectMcp.js"),
      import("./cases/stable.js"),
      import("./harness.js"),
    ]);
    const mcp = await projectMcp(capabilities);
    try {
      // Every stable case but the one that counts the store: bare prism
      // ships no snapshot, so there is no store to count.
      const cases = stableEvalCases.filter(
        (c) => c.id !== "tool-sparql-count-positive",
      );
      const report = await runEvals(cases, {
        runtime: bootRuntime(TEST_FLAGS),
        mcp,
      });
      expect(
        report.cases
          .filter((c) => !c.passed)
          .map((c) => `${c.id}: ${c.detail}`),
      ).toEqual([]);
      expect(
        report.cases.some((c) => c.id === "content-condensed-sdl-token-budget"),
      ).toBe(true);
    } finally {
      await mcp.cleanup();
    }
  });
});
