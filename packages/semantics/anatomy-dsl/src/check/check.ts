import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import checkText from "./checkText.js";
import { RULE_IDS, YAML_FILE_ENDINGS } from "./constants.js";
import findAnatomyFiles from "./findAnatomyFiles.js";
import type {
  AnatomyCheckReport,
  AnatomyFinding,
  CheckOptions,
} from "./types.js";

/** Why a path cannot be read, without the absolute path the error names. */
function unreadable(file: string, error: unknown): AnatomyFinding {
  const { code, message } = error as NodeJS.ErrnoException;
  return {
    severity: "failure",
    message: `cannot be read: ${code ?? message}`,
    rule: RULE_IDS.unreadable,
    file,
  };
}

/** The files one path stands for, or the finding that it stands for none. */
async function expand(
  path: string,
  cwd: string,
): Promise<string[] | AnatomyFinding> {
  try {
    if ((await stat(resolve(cwd, path))).isDirectory()) {
      const files = await findAnatomyFiles(path, cwd);
      return files.length > 0
        ? files
        : {
            severity: "failure",
            message: "holds no .anatomy.yaml file",
            rule: RULE_IDS.noAnatomy,
            file: path,
          };
    }
  } catch (error) {
    return unreadable(path, error);
  }
  return YAML_FILE_ENDINGS.some((ending) => path.endsWith(ending))
    ? [path]
    : {
        severity: "failure",
        message: "is not a YAML file",
        rule: RULE_IDS.notYaml,
        file: path,
      };
}

/**
 * Check anatomy files against the anatomy language, and return what was found
 * without printing anything. Each path is a file or a folder; a folder stands
 * for every `.anatomy.yaml` file beneath it, and a file named on its own must
 * be a YAML file. Each file is parsed the way every consumer of an anatomy
 * parses it, and yields at most one finding: the first problem, with the rule
 * it breaks and, when the YAML can say, its line and column. A path that
 * cannot be read, or stands for no anatomy file, is a finding too, and the
 * other paths are still checked.
 *
 * @param paths - Files and folders, absolute or relative to `options.cwd`.
 * @param options - Where relative paths are read from.
 * @returns The files checked and the findings, each file spelled from the
 *   path it was found under.
 * @note Impure: reads the file system.
 */
export default async function check(
  paths: readonly string[],
  options: CheckOptions = {},
): Promise<AnatomyCheckReport> {
  const cwd = options.cwd ?? process.cwd();
  const report: AnatomyCheckReport = { files: [], findings: [] };
  for (const path of paths) {
    const expanded = await expand(path, cwd);
    if (!Array.isArray(expanded)) {
      report.findings.push(expanded);
      continue;
    }
    for (const file of expanded) {
      let text: string;
      try {
        text = await readFile(resolve(cwd, file), "utf8");
      } catch (error) {
        report.findings.push(unreadable(file, error));
        continue;
      }
      report.files.push(file);
      const problem = checkText(text);
      if (problem === undefined) continue;
      report.findings.push({
        severity: "failure",
        message: problem.message,
        rule: problem.rule,
        file,
        ...(problem.line === undefined
          ? {}
          : { line: problem.line, column: problem.col }),
      });
    }
  }
  return report;
}
