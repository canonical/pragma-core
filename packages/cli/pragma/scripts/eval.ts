#!/usr/bin/env bun
/**
 * Run the eval cases over pragma's own catalogue — prism's stable cases and
 * the cases over pragma's nouns — and print the report: JSON on stdout, a
 * Markdown summary on stderr. Exits 1 when a case fails.
 */

import "./installDistribution.js";
import {
  bootRuntime,
  capabilities,
  projectMcp,
  runEvals,
  stableEvalCases,
  TEST_FLAGS,
} from "@canonical/prism-cli/testing";
import { readNounEvalCases } from "../src/testing/eval/cases/readNouns.js";

const mcp = await projectMcp(capabilities);
try {
  const report = await runEvals([...stableEvalCases, ...readNounEvalCases], {
    runtime: bootRuntime(TEST_FLAGS),
    mcp,
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  for (const c of report.cases) {
    process.stderr.write(
      `- [${c.passed ? "PASS" : "FAIL"}] ${c.id}${c.passed ? "" : ` — ${c.detail}`}\n`,
    );
  }
  if (report.failed > 0) process.exitCode = 1;
} finally {
  await mcp.cleanup();
}
