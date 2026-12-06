import check from "./check.js";
import { STDIN_ARGUMENT, STDIN_LABEL, USAGE } from "./constants.js";
import formatFinding from "./formatFinding.js";
import readInput from "./readInput.js";
import type { Output, Stdin } from "./types.js";

/**
 * Run the command line `check <file...>` and return its exit code: 0 when
 * every file parses, 1 when any does not, 2 on a usage error or a file that
 * cannot be read (the other files are still checked). A file named `-` is
 * read from `stdin`, and so is a `check` given no file while its input is
 * piped. Each file gets one line on `output.log`: `OK`, or the problem with
 * its line and column when the YAML can say. A file that cannot be read is
 * named on `output.error` with the system's error code, never its message.
 *
 * @note Impure: reads files and standard input, and prints to `output`.
 */
export default async function runCheck(
  args: string[],
  output: Output,
  stdin: Stdin = process.stdin,
): Promise<number> {
  const [command, ...named] = args;
  const files = named.length === 0 && !stdin.isTTY ? [STDIN_ARGUMENT] : named;
  if (command !== "check" || files.length === 0) {
    output.error(USAGE);
    return 2;
  }
  let exitCode = 0;
  for (const name of files) {
    const file = name === STDIN_ARGUMENT ? STDIN_LABEL : name;
    let text: string;
    try {
      text = await readInput(name, stdin);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      output.error(`${file}: cannot be read (${code ?? "unknown error"})`);
      exitCode = 2;
      continue;
    }
    const [finding] = check({ file, text });
    if (finding === undefined) {
      output.log(`${file}: OK`);
      continue;
    }
    output.log(formatFinding({ ...finding, file }));
    exitCode = Math.max(exitCode, 1);
  }
  return exitCode;
}
