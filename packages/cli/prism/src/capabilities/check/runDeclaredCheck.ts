import { relative } from "node:path";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { CHECK_BOUNDS, CHECK_RULES } from "./constants.js";
import gatherCheckFiles from "./gatherCheckFiles.js";
import readCheckerFindings from "./readCheckerFindings.js";
import readCheckFile from "./readCheckFile.js";
import resolveCheckTargets from "./resolveCheckTargets.js";
import summarizeChecks from "./summarizeChecks.js";
import type { CheckBounds, CheckData, CheckFinding } from "./types.js";

/** What a run has gathered so far, kept where a deadline can read it. */
interface Progress {
  checked: number;
  bytes: number;
  readonly findings: CheckFinding[];
  expired: boolean;
}

/**
 * Read and check every file, one at a time, adding to `progress`; stops
 * early when the deadline has passed or the byte bound is reached.
 */
async function checkFiles(
  files: readonly string[],
  root: string,
  load: CheckDeclaration["load"],
  bounds: CheckBounds,
  progress: Progress,
): Promise<void> {
  const checker = await load();
  for (const path of files) {
    if (progress.expired) return;
    const file = relative(root, path);
    const read = await readCheckFile(path, root, bounds.fileBytes);
    if (!("text" in read)) {
      progress.findings.push({ severity: "failure", ...read, file });
      continue;
    }
    progress.bytes += Buffer.byteLength(read.text);
    if (progress.bytes > bounds.totalBytes) {
      progress.findings.push({
        severity: "failure",
        message: `stopped after ${bounds.totalBytes} bytes read; name fewer paths`,
        rule: CHECK_RULES.limit,
      });
      return;
    }
    progress.checked += 1;
    progress.findings.push(
      ...readCheckerFindings(await checker({ file, text: read.text }), file),
    );
  }
}

/**
 * Run one declared check over the paths it was named. The paths are resolved
 * and refused before anything loads; the kernel then finds, opens, verifies
 * and reads every file itself, within {@link CHECK_BOUNDS}, and hands the
 * distribution's checker one file's text at a time, so the checker never
 * touches the file system. A check still running at its deadline answers a
 * failure with what it had found; a checker that blocks without yielding is
 * not interrupted, which the bound on each file's size keeps short. At most
 * `bounds.findings` findings are listed, and the rest counted.
 *
 * @param declaration - The check, as the distribution declares it.
 * @param value - The paths: one or many, as the CLI or an MCP call gives them.
 * @param runtime - The per-invocation runtime; its `cwd` is the workspace.
 * @param bounds - The bounds it runs within.
 * @returns The report, failing when any finding is a failure.
 * @throws PragmaError INVALID_INPUT when a named path is refused.
 * @note Impure — reads the files, and runs the distribution's checker.
 */
export default async function runDeclaredCheck(
  declaration: CheckDeclaration,
  value: unknown,
  runtime: PragmaRuntime,
  bounds: CheckBounds = CHECK_BOUNDS,
): Promise<CheckData> {
  const { root, targets } = resolveCheckTargets(
    declaration,
    value,
    runtime.cwd,
  );
  const gathered = await gatherCheckFiles(
    targets,
    declaration.paths.endings,
    (path) => relative(root, path),
    bounds,
  );
  const progress: Progress = {
    checked: 0,
    bytes: 0,
    findings: [...gathered.findings],
    expired: false,
  };
  const deadline = declaration.deadline ?? bounds.deadline;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      progress.expired = true;
      progress.findings.push({
        severity: "failure",
        message: `did not finish within ${deadline} ms`,
        rule: CHECK_RULES.deadline,
      });
      resolve();
    }, deadline);
  });
  try {
    await Promise.race([
      checkFiles(gathered.files, root, declaration.load, bounds, progress),
      expiry,
    ]);
  } finally {
    clearTimeout(timer);
  }

  // Counted over every finding, listed up to the bound.
  const failed = progress.findings.some((f) => f.severity === "failure");
  const counted = summarizeChecks([
    {
      id: declaration.name,
      status: failed ? "fail" : "pass",
      summary: `${progress.checked} file(s) checked`,
      findings: progress.findings,
    },
  ]);
  const omitted = progress.findings.length - bounds.findings;
  return {
    ...counted,
    steps: counted.steps.map((step) => ({
      ...step,
      findings: step.findings.slice(0, bounds.findings),
      ...(omitted > 0 ? { omitted } : {}),
    })),
  };
}
