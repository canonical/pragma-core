/**
 * Filesystem locations for the store layer: the content-addressed pack cache,
 * the git-ref checkout cache, and the per-project active-pack pointer.
 *
 * The pack cache lives under `$XDG_CACHE_HOME/<bin>/packs/v<format>/<contentHash>/`
 * (content-addressed, so a new source set is a new directory and invalidation
 * is free; partitioned by index format, because the content hash covers the
 * sources and not the format, and CLI versions that write different formats
 * share the cache); ref checkouts under `.../<bin>/refs/`. Which pack answers a
 * project's reads is recorded by a one-line POINTER under
 * `.../<bin>/projects/` — the content hash `sources update` last built there,
 * and nothing else. It lives in the cache rather than the repo because the pack
 * it names is machine-local: a committed pointer would promise a store the next
 * machine does not have.
 *
 * A LEAF module on purpose: it imports node builtins and the distribution's
 * {@link BIN_NAME} and index format, and owns the cache root's XDG resolution outright
 * (`kernel/config/paths.ts` keeps config and state). The storeless `__complete`
 * fast path (`kernel/completion/entitySource.ts`) has to read the pointer, and
 * `completion/safety.test.ts` forbids the config LAYER anywhere on that import
 * graph — so the cache root is resolved here rather than imported. `constants.ts`
 * is not the config layer: it reads inert data, and that same guard positive-lists
 * it.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { baseDir } from "../baseDirs.js";
import { findProjectRoot } from "./findProjectConfig.js";
import { PACK_INDEX_VERSION } from "./graphpack/types.js";

/**
 * `$XDG_CACHE_HOME/<bin>` (default `~/.cache/<bin>`) — the cache root, unless
 * overridden (`kernel/baseDirs.ts` holds the lookup order).
 */
function cacheDir(): string {
  return baseDir("cache").path;
}

/** `$XDG_CACHE_HOME/<bin>/packs` — the content-addressed pack cache root. */
export function packsCacheDir(): string {
  return join(cacheDir(), "packs");
}

/**
 * `$XDG_CACHE_HOME/<bin>/project-nouns` — each project's nouns as help and
 * completion read them, keyed by its config's content.
 */
export function projectNounsCacheDir(): string {
  return join(cacheDir(), "project-nouns");
}

/** `$XDG_CACHE_HOME/<bin>/refs` — cached git-ref checkouts. */
export function refsCacheDir(): string {
  return join(cacheDir(), "refs");
}

/**
 * `$XDG_CACHE_HOME/<bin>/checkouts` — the checkouts of added git packages, one
 * directory per repository and commit, so a locked commit is read offline.
 */
export function checkoutsCacheDir(): string {
  return join(cacheDir(), "checkouts");
}

/**
 * `$XDG_CACHE_HOME/<bin>/npm` — unpacked npm tarballs, one directory per
 * integrity checksum, so a locked version is read offline.
 */
export function npmCacheDir(): string {
  return join(cacheDir(), "npm");
}

/**
 * The cache directory for a pack: `packs/v<PACK_INDEX_VERSION>/<contentHash>`.
 *
 * The format segment keeps a pack written by a CLI with another index format
 * out of reach. Such a pack sits in its own `v<n>/` folder (or directly under
 * `packs/`, the layout before the segment existed), so it is neither reused by
 * a build nor read by this CLI; a pointer naming it resolves as missing.
 */
export function packDir(contentHash: string): string {
  return join(packsCacheDir(), `v${PACK_INDEX_VERSION}`, contentHash);
}

/**
 * The active-pack pointer for a project: `$XDG_CACHE_HOME/<bin>/projects/<key>`.
 *
 * The key is the SHA-256 of the project root (the folder holding the nearest
 * project config), or of the resolved `cwd` outside any project, so a command
 * run from a subfolder reads the store built at the root — a hash rather than the path
 * itself so a deep project directory can never exceed the 255-byte filename
 * limit, and a cryptographic one so two projects can never collide onto each
 * other's graph.
 */
export function activePackPath(cwd: string): string {
  return join(
    cacheDir(),
    "projects",
    createHash("sha256")
      .update(findProjectRoot(cwd) ?? resolve(cwd))
      .digest("hex"),
  );
}

/**
 * The active-pack pointer of the GLOBAL package set:
 * `$XDG_CACHE_HOME/<bin>/projects/global`. It serves every command run outside
 * a project once a global lock exists; a project's pointer is a 64-hex key, so
 * the two can never collide.
 */
export function globalPackPath(): string {
  return join(cacheDir(), "projects", "global");
}

/**
 * `$XDG_CACHE_HOME/<bin>/skill-views` — the copies of each scope's package
 * skills, one folder per content hash, which `skill` reads in that scope.
 */
export function skillViewsDir(): string {
  return join(cacheDir(), "skill-views");
}

/**
 * Where the skill view a pointer's build made is named: beside the pointer,
 * as `<pointer>.skills`, holding the view's hash.
 *
 * @param pointerPath - An active-pack pointer path.
 */
export function skillRecordPath(pointerPath: string): string {
  return `${pointerPath}.skills`;
}

/**
 * Where the digest of the lock file a pointer's pack was built from is kept:
 * beside the pointer, as `<pointer>.lock`.
 *
 * @param pointerPath - An active-pack pointer path.
 * @returns The path of its lock digest record.
 */
export function lockRecordPath(pointerPath: string): string {
  return `${pointerPath}.lock`;
}

/**
 * The content hash of the pack `sources update` built for a project.
 *
 * @param cwd - The project directory.
 * @returns The 64-hex content hash, or `undefined` when the project was never
 *   built. A pointer that is unreadable, or that does not hold exactly one
 *   hash, is treated as absent — a corrupt pointer must never name an arbitrary
 *   cache directory.
 * @note Impure — reads the pointer from the cache.
 */
export function readActivePack(cwd: string): string | undefined {
  return readPointer(activePackPath(cwd));
}

/**
 * Read a one-line, 64-hex record — an active-pack pointer or a lock digest.
 *
 * @param path - The record's path.
 * @returns The hash, or `undefined` when the record is absent, unreadable, or
 *   does not hold exactly one hash.
 * @note Impure — reads from the cache.
 */
export function readPointer(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const hash = readFileSync(path, "utf-8").trim();
    return /^[0-9a-f]{64}$/.test(hash) ? hash : undefined;
  } catch {
    return undefined;
  }
}
