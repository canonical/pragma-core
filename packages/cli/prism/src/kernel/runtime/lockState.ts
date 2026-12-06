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
import { findProjectRoot } from "./findProjectConfig.js";
import {
  activePackPath,
  globalPackPath,
  lockRecordPath,
  readPointer,
  skillRecordPath,
  skillViewsDir,
} from "./paths.js";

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

/**
 * The skill view of the scope a command run in `cwd` loads — the project's
 * inside a project, the global one outside — when that scope was built from
 * exactly the lock on disk.
 *
 * Config-layer-free (it finds the project by the same walk the config layer
 * uses), so the storeless `__complete` path can offer package skills.
 *
 * @param cwd - The working directory.
 * @param verified - Check the view was built from the lock on disk. Shell
 *   completion passes `false`: it only offers names, and reading and hashing
 *   the lock on every keystroke is the cost it must not pay.
 * @returns The view folder, or `undefined` when the scope has none.
 * @note Impure — reads the lock, its record and the view record.
 */
export function activeSkillView(
  cwd: string,
  verified = true,
): string | undefined {
  const root = findProjectRoot(cwd);
  return skillViewOf(
    root === undefined
      ? globalLockScope()
      : projectLockScope(join(root, "_"), cwd),
    verified,
  );
}

/**
 * The skill view of one scope, when it was built from exactly the lock on
 * disk.
 *
 * @param scope - The scope.
 * @returns The view folder, or `undefined`.
 * @note Impure — reads the lock, its record and the view record.
 */
export function skillViewOf(
  scope: LockScope,
  verified = true,
): string | undefined {
  if (verified) {
    const text = readLockText(scope.lockPath);
    if (text === undefined) return undefined;
    if (readPointer(lockRecordPath(scope.pointerPath)) !== lockDigest(text)) {
      return undefined;
    }
  }
  const view = readPointer(skillRecordPath(scope.pointerPath));
  return view === undefined ? undefined : join(skillViewsDir(), view);
}

/** The file in a skill view naming the package each skill folder came from. */
export const VIEW_PACKAGES_FILE = ".packages.json";

/**
 * Which package each skill folder of a view came from.
 *
 * @param view - The view folder.
 * @returns Folder name to package name; empty when unreadable.
 * @note Impure — reads one small file.
 */
export function readViewPackages(view: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(join(view, VIEW_PACKAGES_FILE), "utf-8"),
    );
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}
