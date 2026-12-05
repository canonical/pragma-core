/**
 * The eval cases over pragma's own nouns — block, standard, modifier, token,
 * tier — run through prism's eval harness against this distribution's live
 * capabilities and the design-system fixture graph.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capabilities } from "../../../../prism/src/capabilities/index.js";
import { bootRuntime } from "../../../../prism/src/kernel/runtime/boot.js";
import {
  type EvalEnv,
  runEvals,
} from "../../../../prism/src/testing/eval/harness.js";
import { TEST_FLAGS } from "../../../../prism/src/testing/helpers/projectCli.js";
import { projectMcp } from "../../../../prism/src/testing/helpers/projectMcp.js";
import { readNounEvalCases } from "./cases/readNouns.js";

describe("eval — pragma's read nouns", () => {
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
