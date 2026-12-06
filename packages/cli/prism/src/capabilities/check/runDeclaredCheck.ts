import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { installedDistribution } from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { CHECK_BOUNDS, CHECK_RULES } from "./constants.js";
import gatherCheckFiles from "./gatherCheckFiles.js";
import readCheckerFindings from "./readCheckerFindings.js";
import readCheckFile from "./readCheckFile.js";
import resolveCheckerModule from "./resolveCheckerModule.js";
import resolveCheckTargets from "./resolveCheckTargets.js";
import startCheckerWorker from "./startCheckerWorker.js";
import type {
  CheckBounds,
  CheckData,
  CheckerAnswer,
  CheckerWorker,
  CheckFinding,
  GatheredFile,
} from "./types.js";

/**
 * The findings of a run, kept up to a bound as they arrive and counted
 * beyond it, so a checker returning millions costs no memory.
 */
class FindingTally {
  readonly listed: CheckFinding[] = [];
  failures = 0;
  warnings = 0;
  omitted = 0;

  constructor(private readonly bound: number) {}

  /** Count each finding, and keep it while there is room. */
  add(...findings: readonly CheckFinding[]): void {
    for (const finding of findings) this.count(finding);
  }

  /** Count findings past the bound that were never seen, all failures. */
  addUnseen(failures: number): void {
    this.failures += failures;
    this.omitted += failures;
  }

  private count(finding: CheckFinding): void {
    if (finding.severity === "failure") this.failures += 1;
    else this.warnings += 1;
    if (this.listed.length < this.bound) this.listed.push(finding);
    else this.omitted += 1;
  }
}

/** The finding a file gets when the checker did not answer it. */
function describeEnd(
  answer: Exclude<CheckerAnswer, { readonly kind: "answer" }>,
  file: string,
  bounds: CheckBounds,
): CheckFinding {
  if (answer.kind === "threw") {
    return {
      severity: "failure",
      message: "the checker failed on this file",
      rule: CHECK_RULES.error,
      file,
    };
  }
  if (answer.kind === "memory") {
    return {
      severity: "failure",
      message: `the checker ran out of its ${bounds.memoryMb} MB and was stopped`,
      rule: CHECK_RULES.memory,
      file,
    };
  }
  return {
    severity: "failure",
    message: "the checker's worker stopped",
    rule: CHECK_RULES.error,
    file,
  };
}

/**
 * Read and check every file in turn, adding to `tally`. Stops at the byte
 * bound, when the checker's worker ends, or when `stopped()` says the
 * deadline passed.
 *
 * @returns How many files were checked.
 */
async function checkFiles(
  files: readonly GatheredFile[],
  root: string,
  worker: CheckerWorker,
  bounds: CheckBounds,
  tally: FindingTally,
  stopped: () => boolean,
): Promise<number> {
  let checked = 0;
  let bytes = 0;
  for (const { path, file, named } of files) {
    if (stopped()) break;
    const read = await readCheckFile(path, root, bounds.fileBytes);
    if (!("text" in read)) {
      // A file reached through a link is named by the path it was found
      // under, never by its own name.
      tally.add({
        severity: "failure",
        ...read,
        file: read.rule === CHECK_RULES.outside ? named : file,
      });
      continue;
    }
    bytes += Buffer.byteLength(read.text);
    if (bytes > bounds.totalBytes) {
      tally.add({
        severity: "failure",
        message: `stopped after ${bounds.totalBytes} bytes read; name fewer paths`,
        rule: CHECK_RULES.limit,
      });
      break;
    }
    const answer = await worker.check({ file, text: read.text });
    if (stopped()) break;
    if (answer.kind !== "answer") {
      tally.add(describeEnd(answer, file, bounds));
      if (answer.kind === "threw") {
        checked += 1;
        continue;
      }
      break;
    }
    checked += 1;
    tally.add(...readCheckerFindings(answer.findings, file));
    tally.addUnseen(answer.more);
  }
  return checked;
}

/**
 * Run one declared check over the paths it was named. The paths are resolved
 * and refused before anything loads. The kernel then finds, opens, verifies
 * and reads every file itself, within {@link CHECK_BOUNDS} (a declaration may
 * only lower the file size and the deadline), and hands each file's text to
 * the distribution's checker in a worker thread with a heap cap. At the
 * deadline the worker is terminated, whatever it is doing, and the check
 * fails; so a checker that blocks or allocates without end holds neither the
 * command line nor the MCP server. Findings are kept up to the bound as they
 * arrive and the rest counted; nothing the checker throws is repeated.
 *
 * @param declaration - The check, as the distribution declares it.
 * @param value - The paths: one or many, as the CLI or an MCP call gives them.
 * @param runtime - The per-invocation runtime; its `cwd` is the workspace.
 * @param bounds - The bounds it runs within.
 * @returns The report, failing when any finding is a failure.
 * @throws PragmaError INVALID_INPUT when a named path is refused, and
 *   CONFIG_ERROR when the checker cannot be loaded.
 * @note Impure — reads the files, and runs the distribution's checker.
 */
export default async function runDeclaredCheck(
  declaration: CheckDeclaration,
  value: unknown,
  runtime: PragmaRuntime,
  bounds: CheckBounds = CHECK_BOUNDS,
): Promise<CheckData> {
  const limits: CheckBounds = {
    ...bounds,
    fileBytes: Math.min(bounds.fileBytes, declaration.maxFileBytes ?? Infinity),
    deadline: Math.min(bounds.deadline, declaration.deadline ?? Infinity),
  };
  const { root, targets } = resolveCheckTargets(
    declaration,
    value,
    runtime.cwd,
  );
  const moduleUrl = resolveCheckerModule(
    declaration,
    installedDistribution().package,
  );
  const tally = new FindingTally(limits.findings);
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let worker: CheckerWorker | undefined;
  const deadline = new Promise<"expired">((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve("expired");
    }, limits.deadline);
  });

  let checked = 0;
  try {
    const run = async (): Promise<number> => {
      const gathered = await gatherCheckFiles(
        targets,
        declaration.paths.endings,
        limits,
      );
      tally.add(...gathered.findings);
      if (gathered.files.length === 0 || expired) return 0;
      worker = startCheckerWorker(
        moduleUrl,
        declaration.checker.export,
        limits,
      );
      if (!(await worker.ready())) {
        throw new PragmaError({
          code: "CONFIG_ERROR",
          message: `check ${declaration.name} cannot load its checker.`,
        });
      }
      return checkFiles(
        gathered.files,
        root,
        worker,
        limits,
        tally,
        () => expired,
      );
    };
    const running = run();
    // Past the deadline the run is abandoned; its later failure is not news.
    running.catch(() => {});
    const outcome = await Promise.race([running, deadline]);
    if (outcome === "expired") {
      tally.add({
        severity: "failure",
        message: `did not finish within ${limits.deadline} ms, and was stopped`,
        rule: CHECK_RULES.deadline,
      });
    } else {
      checked = outcome;
    }
  } finally {
    clearTimeout(timer);
    await worker?.stop();
  }

  return {
    passed: tally.failures === 0,
    failures: tally.failures,
    warnings: tally.warnings,
    steps: [
      {
        id: declaration.name,
        status: tally.failures === 0 ? "pass" : "fail",
        summary: `${checked} file(s) checked`,
        findings: tally.listed,
        ...(tally.omitted > 0 ? { omitted: tally.omitted } : {}),
      },
    ],
  };
}
