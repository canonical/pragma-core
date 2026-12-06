import check from "./check.js";
import checkText from "./checkText.js";
import { STDIN_ARGUMENT, STDIN_LABEL, USAGE } from "./constants.js";
import formatFinding from "./formatFinding.js";
import readInput from "./readInput.js";
import type { Output, Stdin } from "./types.js";

/** The prefix of the rules that are about a path rather than its text. */
const PATH_RULE = "file.";

/**
 * Run the command line `check <path...>` and return its exit code: 0 when
 * every file parses, 1 when any does not, 2 on a usage error or a path that
 * cannot be read or holds no anatomy (the other paths are still checked).
 * Each path is a file or a folder, read by {@link check}. A path named `-` is
 * read from `stdin`, and so is a `check` given no path while its input is
 * piped. Each file gets one line on `output.log`: `OK`, or the problem with
 * its line and column when the YAML can say; a path's own problem goes to
 * `output.error`.
 *
 * @note Impure: reads files and standard input, and prints to `output`.
 */
export default async function runCheck(
  args: string[],
  output: Output,
  stdin: Stdin = process.stdin,
): Promise<number> {
  const [command, ...named] = args;
  const paths = named.length === 0 && !stdin.isTTY ? [STDIN_ARGUMENT] : named;
  if (command !== "check" || paths.length === 0) {
    output.error(USAGE);
    return 2;
  }
  let exitCode = 0;
  for (const path of paths) {
    if (path === STDIN_ARGUMENT) {
      const problem = checkText(await readInput(path, stdin));
      output.log(
        problem === undefined
          ? `${STDIN_LABEL}: OK`
          : formatFinding({
              ...problem,
              file: STDIN_LABEL,
              column: problem.col,
            }),
      );
      if (problem !== undefined) exitCode = Math.max(exitCode, 1);
      continue;
    }
    const { files, findings } = await check([path]);
    for (const finding of findings) {
      if (!finding.rule.startsWith(PATH_RULE)) continue;
      output.error(formatFinding(finding));
      exitCode = 2;
    }
    for (const file of files) {
      const found = findings.find((finding) => finding.file === file);
      output.log(found === undefined ? `${file}: OK` : formatFinding(found));
      if (found !== undefined) exitCode = Math.max(exitCode, 1);
    }
  }
  return exitCode;
}
