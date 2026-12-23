/**
 * The four base directories every file the program keeps lives under, and the
 * one lookup order that decides each of them.
 *
 * For each kind, the first of these that is set wins:
 *
 * 1. `<PREFIX>_<KIND>_DIR` (`PRISM_CACHE_DIR`, `PRAGMA_CONFIG_DIR`, …), used as
 *    the directory itself, with nothing appended.
 * 2. `$XDG_<KIND>_HOME/<name>`.
 * 3. The XDG default under the home directory, plus `<name>`.
 *
 * `<PREFIX>` and `<name>` are the distribution's, so two distributions installed
 * side by side never share a configuration, a cache or a data directory. Every
 * path the program keeps derives from one of these four, and `doctor` prints
 * each one together with the step of this order that chose it.
 *
 * A LEAF on purpose: it imports node builtins and the inert identity module
 * only, so the storeless `__complete` path can resolve the cache root.
 */

import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { BIN_NAME, ENV_PREFIX } from "../constants.js";

/** The kinds of base directory. */
export type BaseDirKind = "config" | "data" | "state" | "cache";

/** A resolved base directory, with the step of the lookup order that chose it. */
export interface BaseDir {
  readonly path: string;
  /** The variable that chose it, or `default` when none was set. */
  readonly from: string;
}

/** The XDG variable and default location of each kind. */
const XDG: Readonly<
  Record<BaseDirKind, { readonly variable: string; readonly fallback: string }>
> = {
  config: { variable: "XDG_CONFIG_HOME", fallback: ".config" },
  data: { variable: "XDG_DATA_HOME", fallback: join(".local", "share") },
  state: { variable: "XDG_STATE_HOME", fallback: join(".local", "state") },
  cache: { variable: "XDG_CACHE_HOME", fallback: ".cache" },
};

/** The distribution's own override variable for a kind (`PRISM_CACHE_DIR`). */
export function overrideVariable(kind: BaseDirKind): string {
  return `${ENV_PREFIX}_${kind.toUpperCase()}_DIR`;
}

/**
 * Resolve one base directory.
 *
 * An empty or relative value is ignored, as the XDG specification asks of its
 * own variables, so a stray `export PRISM_CACHE_DIR=` falls through to the next
 * step instead of writing into the working directory.
 *
 * @param kind - Which base directory.
 * @returns Its absolute path and what chose it.
 * @note Impure — reads the environment and the home directory.
 */
export function baseDir(kind: BaseDirKind): BaseDir {
  const override = overrideVariable(kind);
  const own = process.env[override];
  if (own !== undefined && isAbsolute(own)) {
    return { path: resolve(own), from: override };
  }
  const { variable, fallback } = XDG[kind];
  const xdg = process.env[variable];
  if (xdg !== undefined && isAbsolute(xdg)) {
    return { path: join(xdg, BIN_NAME), from: variable };
  }
  return { path: join(homedir(), fallback, BIN_NAME), from: "default" };
}
