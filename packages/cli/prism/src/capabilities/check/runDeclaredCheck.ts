import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { assertInsideWorkspace } from "../shared/index.js";
import summarizeChecks from "./summarizeChecks.js";
import type { CheckData, CheckFinding } from "./types.js";

/**
 * Run one declared check over the paths it was given: refuse a path that
 * leaves the workspace before anything reads it, load the distribution's
 * checker, and report what it found as `check`'s one-step result. Only the
 * fields `check` knows are kept from each finding.
 *
 * @param declaration - The check, as the distribution declares it.
 * @param value - The paths: one or many, as the CLI or an MCP call gives them.
 * @param runtime - The per-invocation runtime; its `cwd` is the workspace.
 * @returns The report, failing when any finding is a failure.
 * @throws PragmaError INVALID_INPUT when no path is given or one leaves the
 *   workspace.
 * @note Impure — the checker reads the files.
 */
export default async function runDeclaredCheck(
  declaration: CheckDeclaration,
  value: unknown,
  runtime: PragmaRuntime,
): Promise<CheckData> {
  const field = declaration.paths.name;
  const paths = [value ?? []].flat().map(String);
  if (paths.length === 0) {
    throw new PragmaError({
      code: "INVALID_INPUT",
      message: `check ${declaration.name} needs at least one ${field}.`,
      recovery: { message: "Name at least one file or folder." },
    });
  }
  for (const path of paths) assertInsideWorkspace(field, path, runtime.cwd);

  const checker = await declaration.load();
  const report = await checker(paths, { cwd: runtime.cwd });
  const findings = report.findings.map(
    ({ severity, message, rule, file, line, column }): CheckFinding => ({
      severity,
      message,
      ...(rule === undefined ? {} : { rule }),
      ...(file === undefined ? {} : { file }),
      ...(line === undefined ? {} : { line }),
      ...(column === undefined ? {} : { column }),
    }),
  );
  const failed = findings.some((finding) => finding.severity === "failure");
  return summarizeChecks([
    {
      id: declaration.name,
      status: failed ? "fail" : "pass",
      summary: `${report.files.length} file(s) checked`,
      findings,
    },
  ]);
}
