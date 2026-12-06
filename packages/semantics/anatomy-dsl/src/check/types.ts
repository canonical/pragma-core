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

/** Anatomy text to check, and the file it was read from, if any. */
export interface AnatomySource {
  /** The file, as the caller spells it; only the caller uses it. */
  readonly file?: string;
  readonly text: string;
}

/**
 * One thing `check` found: the rule it breaks and, when the YAML can say, the
 * line and column. Its message quotes at most a short piece of the value the
 * rule rejects, never a mapping.
 */
export interface AnatomyFinding {
  /** Every finding fails the check. */
  severity: "failure";
  message: string;
  /** The rule's id: `yaml.syntax`, `anatomy.document` or `value.<rule>`. */
  rule: string;
  line?: number;
  column?: number;
}
