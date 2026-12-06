/**
 * Data shapes for `check`.
 */

import type { CHECK_BOUNDS } from "./constants.js";

/** The four built-in checks, in the order they run. */
export type CheckStepId = "configuration" | "packages" | "contract" | "shapes";

/** How a check came out: `skip` when an earlier failure left nothing to check. */
export type CheckStepStatus = "pass" | "fail" | "skip";

/**
 * One thing a check found. Each names what the tooling knows and nothing it
 * does not: a parse error has a file and a line; a term has a file; a shape
 * result has a thing and a property, because the store keeps no record of
 * which file a statement came from.
 */
export interface CheckFinding {
  /** A `failure` fails the check; a `warning` is reported and does not. */
  readonly severity: "failure" | "warning";
  readonly message: string;
  /** The package, as the configuration names it. */
  readonly package?: string;
  /**
   * The file: relative to the package's root, or, for a declared check, as
   * the path it was found under spells it.
   */
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  /** The rule a declared check says the finding breaks. */
  readonly rule?: string;
  /** The thing a shape result is about, as a prefixed name where one fits. */
  readonly thing?: string;
  /** The property a shape result is about. */
  readonly property?: string;
}

/** The bounds a declared check runs within, as {@link CHECK_BOUNDS} states them. */
export type CheckBounds = {
  readonly [Bound in keyof typeof CHECK_BOUNDS]: number;
};

/** One check's outcome. */
export interface CheckStep {
  /** A built-in check's id ({@link CheckStepId}), or a declared check's name. */
  readonly id: string;
  readonly status: CheckStepStatus;
  /** One line: what was checked, or why it was skipped. */
  readonly summary: string;
  readonly findings: readonly CheckFinding[];
  /** Findings left out of `findings` by the bound on how many are listed. */
  readonly omitted?: number;
}

/**
 * What `check` reports: every check, the verdict and the counts. In the JSON
 * envelope `ok` says the command ran; `passed` says whether the project
 * passed.
 */
export interface CheckData {
  /** True when no finding is a failure; the exit code follows it. */
  readonly passed: boolean;
  readonly steps: readonly CheckStep[];
  /** Findings that fail the project. Non-zero exits 1. */
  readonly failures: number;
  readonly warnings: number;
}

/** What reading one file gave: its text, or why it was not read. */
export type CheckFileRead =
  | { readonly text: string }
  | { readonly rule: string; readonly message: string };

/** What gathering found: the files to read, and what stopped it anywhere. */
export interface GatheredFiles {
  /** Absolute paths, each once, in a stable order. */
  readonly files: readonly string[];
  /** Findings about folders, each naming its path relative to the workspace. */
  readonly findings: readonly CheckFinding[];
}

/** The workspace a declared check reads, and the paths it was named. */
export interface CheckTargets {
  /** The workspace's real, absolute path. */
  readonly root: string;
  /** Each named path, real and absolute, with whether it is a folder. */
  readonly targets: readonly {
    readonly path: string;
    readonly folder: boolean;
  }[];
}
