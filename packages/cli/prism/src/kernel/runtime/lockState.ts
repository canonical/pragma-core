/**
 * Where a lock file lives, and whether the built store was built from it.
 *
 * A project's lock sits beside its configuration (`<bin>.lock` next to
 * `<bin>.config.ts`) and is committed. The global package set has its own lock
 * in the data directory, and it serves only commands run outside any project:
 * inside one, the project's configuration and lock are all that load.
 *
 * Each build records the SHA-256 of the lock it was built from beside the
 * active-pack pointer (`lockRecordPath`). Boot compares that record with the
 * lock on disk, so a lock that moved since the build — a pull that brought a
 * teammate's pins, a hand edit — stops reads with a message instead of
 * answering from a graph the lock no longer names.
 *
 * Storeless and config-layer-free: it reads two small files and hashes one.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BIN_NAME } from "../../constants.js";
import { baseDir } from "../baseDirs.js";
import { activePackPath, globalPackPath } from "./paths.js";

/** Which package set a lock pins, and the files that belong to it. */
export interface LockScope {
  readonly kind: "project" | "global";
  /** The lock file. */
  readonly lockPath: string;
  /** The directory relative path sources are recorded against. */
  readonly root: string;
  /** The active-pack pointer a build from this lock writes. */
  readonly pointerPath: string;
}

/** The lock file's name: the distribution's name with `.lock`. */
export function lockFileName(): string {
  return `${BIN_NAME}.lock`;
}

/**
 * The project's lock scope: the lock beside the configuration, the pointer of
 * the working directory (the same one `sources update` writes).
 *
 * @param projectConfigPath - The project configuration file.
 * @param cwd - The working directory.
 */
export function projectLockScope(
  projectConfigPath: string,
  cwd: string,
): LockScope {
  const root = dirname(projectConfigPath);
  return {
    kind: "project",
    lockPath: join(root, lockFileName()),
    root,
    pointerPath: activePackPath(cwd),
  };
}

/** The global lock scope: the lock in the data directory, one shared pointer. */
export function globalLockScope(): LockScope {
  const root = baseDir("data").path;
  return {
    kind: "global",
    lockPath: join(root, lockFileName()),
    root,
    pointerPath: globalPackPath(),
  };
}

/**
 * The scope a command run in `cwd` loads: the project's when there is a
 * project configuration, the global one otherwise.
 *
 * @param projectConfigPath - The project configuration file, if one was found.
 * @param cwd - The working directory.
 */
export function lockScopeFor(
  projectConfigPath: string | undefined,
  cwd: string,
): LockScope {
  return projectConfigPath === undefined
    ? globalLockScope()
    : projectLockScope(projectConfigPath, cwd);
}

/**
 * The digest a build records for a lock: SHA-256 over its exact bytes.
 *
 * @param text - The lock file's contents.
 * @returns 64 lowercase hex characters.
 */
export function lockDigest(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Read a lock file's text.
 *
 * @param path - The lock file.
 * @returns Its contents, or `undefined` when there is none.
 * @note Impure — reads the filesystem.
 */
export function readLockText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return undefined;
  }
}
