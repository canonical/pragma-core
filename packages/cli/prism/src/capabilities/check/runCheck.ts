/**
 * The `check` run body: the four checks, in order, each skipped when an
 * earlier failure leaves nothing for it to check.
 *
 * 1. The configuration loads and every package it names is found.
 * 2. Every package is well formed: its files parse, its data uses only
 *    defined terms.
 * 3. What the packages serve satisfies the contract.
 * 4. Where shapes exist, the validation report has no violation.
 *
 * Lazily imported by `check.verb.ts`, so neither the engine nor the contract
 * lands on the help or completion path.
 */

import { rmSync } from "node:fs";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { buildPackPrefixes } from "../sources/runUpdate.js";
import { checkConfiguration } from "./checkConfiguration.js";
import { checkContract } from "./checkContract.js";
import { checkPackages } from "./checkPackages.js";
import { checkShapes } from "./checkShapes.js";
import type { CheckData, CheckStep, CheckStepId } from "./types.js";

/** A check that did not run, and why. */
const skipped = (id: CheckStepId, summary: string): CheckStep => ({
  id,
  status: "skip",
  summary,
  findings: [],
});

/** Count the findings across the checks. */
function summarize(steps: readonly CheckStep[]): CheckData {
  const findings = steps.flatMap((step) => step.findings);
  const failures = findings.filter(
    (finding) => finding.severity === "failure",
  ).length;
  return {
    passed: failures === 0,
    steps,
    failures,
    warnings: findings.filter((finding) => finding.severity === "warning")
      .length,
  };
}

/**
 * Check the project in the runtime's working directory.
 *
 * @param runtime - The per-invocation runtime.
 * @returns Every check's outcome and the counts.
 * @note Impure — reads the configuration and the packages, builds a pack
 *   into the cache, validates it.
 */
export async function runCheck(runtime: PragmaRuntime): Promise<CheckData> {
  const configuration = await checkConfiguration(runtime);
  if (configuration.step.status === "fail") {
    return summarize([
      configuration.step,
      skipped("packages", "skipped: the configuration check failed"),
      skipped("contract", "skipped: the configuration check failed"),
      skipped("shapes", "skipped: the configuration check failed"),
    ]);
  }

  const { packages } = configuration;
  const prefixes = buildPackPrefixes(
    packages.flatMap((found) => found.sources),
    configuration.prefixes,
  );
  const wellFormed = checkPackages(packages, prefixes);
  if (!wellFormed.parsed) {
    return summarize([
      configuration.step,
      wellFormed.step,
      skipped("contract", "skipped: a file does not parse"),
      skipped("shapes", "skipped: a file does not parse"),
    ]);
  }

  const contract = await checkContract(
    packages,
    configuration.prefixes,
    runtime.cwd,
    wellFormed.typed,
  );
  const session = contract.session;
  if (session === undefined) {
    const shapes: CheckStep =
      contract.shapeRefusal === undefined
        ? skipped("shapes", "skipped: there is no store to validate")
        : {
            id: "shapes",
            status: "fail",
            summary: "the engine cannot compile the shapes",
            findings: contract.shapeRefusal.map((message) => ({
              severity: "failure",
              message,
            })),
          };
    return summarize([
      configuration.step,
      wellFormed.step,
      contract.step,
      shapes,
    ]);
  }
  try {
    return summarize([
      configuration.step,
      wellFormed.step,
      contract.step,
      await checkShapes(session),
    ]);
  } finally {
    session.store.dispose();
    if (contract.discard !== undefined) {
      rmSync(contract.discard, { recursive: true, force: true });
    }
  }
}
