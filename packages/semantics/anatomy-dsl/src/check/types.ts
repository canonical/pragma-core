/** Where standard input is read from: the process's own, or a stand-in. */
export type Stdin = NodeJS.ReadableStream & { isTTY?: boolean };

/** Where the command prints: results to `log`, usage and read errors to `error`. */
export type Output = Pick<Console, "log" | "error">;

/**
 * Why a document does not parse, the rule it breaks, and where, when the YAML
 * can say.
 */
export interface Problem {
  message: string;
  /** The rule's id: `yaml.syntax`, `anatomy.document` or `value.<rule>`. */
  rule: string;
  line?: number;
  col?: number;
}

/**
 * One thing `check` found. It names the file, the rule and, when the YAML can
 * say, the line and column; it never quotes more of the file than the value
 * the rule rejects.
 */
export interface AnatomyFinding {
  /** Every finding fails the check. */
  severity: "failure";
  message: string;
  /** The rule's id: `file.<reason>`, `yaml.syntax`, `anatomy.document` or `value.<rule>`. */
  rule: string;
  /** The file, spelled from the path it was found under. */
  file: string;
  line?: number;
  column?: number;
}

/** What `check` reports: the files it read, and what it found in them. */
export interface AnatomyCheckReport {
  /** Every file read and checked, in the order it was checked. */
  files: string[];
  findings: AnatomyFinding[];
}

/** How `check` reads the paths it is given. */
export interface CheckOptions {
  /** The folder relative paths are read from; the process's own when absent. */
  cwd?: string;
}
