import type { CheckData, CheckStep } from "./types.js";

/**
 * Count the findings across the checks that ran, and give the verdict: the
 * report passes when no finding is a failure.
 *
 * @param steps - Every check's outcome, in the order they ran.
 * @returns The report `check` and each declared check render.
 */
export default function summarizeChecks(
  steps: readonly CheckStep[],
): CheckData {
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
