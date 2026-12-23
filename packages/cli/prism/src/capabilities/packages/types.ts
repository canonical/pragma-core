/**
 * Data shapes for `add`, `remove`, `update` and `init`.
 */

import type { SourcesUpdateData } from "../sources/types.js";

/** One package whose pin changed: absent `from` is new, absent `to` removed. */
export interface PackageChange {
  readonly name: string;
  readonly from?: string;
  readonly to?: string;
}

/** The result of `add`, `remove` and `update`: the build, and the lock. */
export interface PackagesData extends SourcesUpdateData {
  /** The lock file written. */
  readonly lockPath: string;
  /** Whether the project's packages or the global set were changed. */
  readonly scope: "project" | "global";
  /** The packages whose pins changed. */
  readonly changes: readonly PackageChange[];
}

/** The result of `init`. */
export interface InitData {
  /** The package folder. */
  readonly dir: string;
  /** The package name written into the manifest. */
  readonly name: string;
  /** The paths created, relative to `dir`. */
  readonly created: readonly string[];
}
