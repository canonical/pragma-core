/**
 * The eval cases over pragma's own catalogue, run through prism's eval
 * harness against this distribution's live capabilities: the cases over its
 * own nouns (block, standard, modifier, token, tier) on the design-system
 * fixture graph, and prism's stable cases — among them the token budget on
 * the whole tool catalogue (`catalogueBudget` in `pragma.conf.ts`).
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capabilities } from "../../../../prism/src/capabilities/index.js";
import { bootRuntime } from "../../../../prism/src/kernel/runtime/boot.js";
import { stableEvalCases } from "../../../../prism/src/testing/eval/cases/stable.js";
import {
  type EvalEnv,
  runEvals,
} from "../../../../prism/src/testing/eval/harness.js";
import { TEST_FLAGS } from "../../../../prism/src/testing/helpers/projectCli.js";
import { projectMcp } from "../../../../prism/src/testing/helpers/projectMcp.js";
import { readNounEvalCases } from "./cases/readNouns.js";

describe("eval — pragma's catalogue", () => {
  let env: EvalEnv;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const runtime = bootRuntime(TEST_FLAGS);
    const mcp = await projectMcp(capabilities);
    env = { runtime, mcp };
    cleanup = () => mcp.cleanup();
  });

  afterAll(async () => {
    await cleanup();
  });

  it("runs every stable case clean against pragma's catalogue", async () => {
    const report = await runEvals(stableEvalCases, env);
    const failures = report.cases.filter((c) => !c.passed);
    expect(
      failures.map((c) => `${c.id}: ${c.detail ?? ""}`),
      "stable eval cases failed against pragma's catalogue",
    ).toEqual([]);
    expect(
      report.cases.some((c) => c.id === "content-condensed-sdl-token-budget"),
    ).toBe(true);
  });

  it("runs every read-noun case clean", async () => {
    const report = await runEvals(readNounEvalCases, env);
    const failures = report.cases.filter((c) => !c.passed);
    expect(
      failures.map((c) => `${c.id}: ${c.detail ?? ""}`),
      "read-noun eval cases failed",
    ).toEqual([]);
    expect(report.cases.length).toBe(readNounEvalCases.length);
  });
});
