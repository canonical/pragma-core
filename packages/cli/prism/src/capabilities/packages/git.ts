/**
 * git sources: resolve what a source asks for to a commit, and check a commit
 * out into the cache, one folder per repository and commit.
 *
 * Every git call goes through `kernel/runtime/refs/gitOps.ts`: the system
 * `git`, a fixed argument list, no shell, no hooks, no submodules, only the
 * `file`, `https` and `ssh` transports, and no prompt when nobody can answer
 * one. A checkout is never executed or imported from; `files.ts` reads it as
 * plain files.
 *
 * A source with no `--tag`, `--branch` or `--rev` follows the repository's
 * default branch (`HEAD`). A locked commit already in the cache is read with
 * no network at all.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { PragmaError } from "../../kernel/error/index.js";
import { checkoutsCacheDir } from "../../kernel/runtime/paths.js";
import {
  fetchRevision,
  type TreeEntry,
} from "../../kernel/runtime/refs/gitOps.js";
import { redactUrl } from "../../kernel/runtime/refs/index.js";
import { isInside, PACKAGE_LIMITS } from "./files.js";
import type { PackageSource } from "./source.js";

/** A git source. */
export type GitSource = Extract<PackageSource, { kind: "git" }>;

/** What to ask the remote for. */
function want(source: GitSource): string {
  if (source.rev !== undefined) return source.rev;
  if (source.tag !== undefined) return `refs/tags/${source.tag}`;
  if (source.branch !== undefined) return `refs/heads/${source.branch}`;
  return "HEAD";
}

/**
 * The cache folder of one repository and package folder: only that folder is
 * checked out, so the same repository read at two subpaths is two folders.
 */
function repositoryFolder(source: GitSource): string {
  return join(
    checkoutsCacheDir(),
    createHash("sha256")
      .update(`${source.url}\0${source.subpath ?? ""}`)
      .digest("hex")
      .slice(0, 32),
  );
}

/**
 * Refuse a tree before it is written: a link, a submodule, or sizes over the
 * package limits, read from `ls-tree` so nothing large is ever checked out.
 */
function inspectTree(source: GitSource, entries: readonly TreeEntry[]): void {
  let total = 0;
  let count = 0;
  const refuse = (message: string): never => {
    throw PragmaError.configError(
      `${redactUrl(source.url)}${source.subpath === undefined ? "" : ` (${source.subpath})`} cannot be read: ${message}.`,
    );
  };
  for (const entry of entries) {
    if (entry.mode === "120000")
      refuse(
        `${entry.path} is a symbolic link, and a package holds plain files only`,
      );
    if (entry.type !== "blob")
      refuse(`${entry.path} is a ${entry.type}, not a file`);
    if (entry.size > PACKAGE_LIMITS.maxFileBytes) {
      refuse(
        Number.isFinite(entry.size)
          ? `${entry.path} is ${entry.size} bytes, over the ${PACKAGE_LIMITS.maxFileBytes}-byte limit for one file`
          : `${entry.path} is over the ${PACKAGE_LIMITS.maxFileBytes}-byte limit for one file`,
      );
    }
    total += entry.size;
    count += 1;
  }
  if (total > PACKAGE_LIMITS.maxTotalBytes)
    refuse(
      `its files exceed the ${PACKAGE_LIMITS.maxTotalBytes}-byte limit for a package`,
    );
  if (count > PACKAGE_LIMITS.maxFiles)
    refuse(`it holds more than ${PACKAGE_LIMITS.maxFiles} files`);
}

/** git's own reason for a failure, from its captured stderr. */
function gitReason(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  const text = stderr == null ? "" : String(stderr).trim();
  return text || (error instanceof Error ? error.message : String(error));
}

/**
 * Fetch into a staging folder, then move it to the commit's cache folder.
 *
 * @returns The commit and its folder.
 * @note Impure — runs git, writes the cache.
 */
function fetchInto(
  source: GitSource,
  what: string,
): { commit: string; dir: string } {
  const repo = repositoryFolder(source);
  mkdirSync(repo, { recursive: true });
  const staging = join(repo, `.staging-${randomBytes(8).toString("hex")}`);
  let commit: string;
  try {
    const prefix = source.subpath === undefined ? "" : `${source.subpath}/`;
    commit = fetchRevision(source.url, what, staging, {
      // A plain prefix test, never a pathspec: a subpath is matched as the
      // characters it is, so nothing escapes the inspection.
      include: (path) => path.startsWith(prefix),
      inspect: (entries) => inspectTree(source, entries),
      blobLimit: PACKAGE_LIMITS.maxFileBytes,
    });
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    if (error instanceof PragmaError) throw error;
    throw PragmaError.configError(
      `Cannot fetch ${redactUrl(source.url)} at ${what}: ${gitReason(error)}`,
      {
        recovery: {
          message:
            "Check the URL, the tag, branch or commit, your network and your git credentials. A commit the lock already pins is read from the cache with no network.",
        },
      },
    );
  }
  if (
    source.subpath !== undefined &&
    !existsSync(join(staging, source.subpath))
  ) {
    // Nothing was written under the subpath: drop the empty folder rather
    // than keep it under the commit's name.
    rmSync(staging, { recursive: true, force: true });
    throw PragmaError.configError(
      `${redactUrl(source.url)} has no folder ${source.subpath} at ${commit.slice(0, 12)}.`,
    );
  }
  const dir = join(repo, commit);
  try {
    if (existsSync(dir)) throw new Error("present");
    renameSync(staging, dir);
  } catch {
    // Another run checked the same commit out first: keep its folder.
    rmSync(staging, { recursive: true, force: true });
  }
  return { commit, dir };
}

/**
 * Resolve a source to the commit it asks for now, and check it out.
 *
 * @param source - The git source.
 * @returns The commit and its checkout.
 * @note Impure — network, writes the cache.
 */
export function resolveGit(source: GitSource): { commit: string; dir: string } {
  return fetchInto(source, want(source));
}

/**
 * The checkout of a locked commit: from the cache when it is there, otherwise
 * fetched by its SHA.
 *
 * @param source - The git source.
 * @param commit - The locked commit.
 * @returns The checkout folder.
 * @note Impure — may use the network, writes the cache.
 */
export function fetchGit(source: GitSource, commit: string): string {
  const dir = join(repositoryFolder(source), commit);
  if (existsSync(dir)) return dir;
  const fetched = fetchInto(source, commit);
  if (fetched.commit !== commit) {
    throw PragmaError.configError(
      `${redactUrl(source.url)} answered commit ${fetched.commit} when asked for ${commit}.`,
    );
  }
  return fetched.dir;
}

/**
 * The package folder inside a checkout: its `subpath`, which must stay inside
 * the checkout once links are resolved.
 *
 * @param source - The git source.
 * @param checkout - The checkout folder.
 * @returns The package folder.
 * @throws PragmaError CONFIG_ERROR when the subpath is missing or leaves the
 *   checkout.
 */
export function gitPackageRoot(source: GitSource, checkout: string): string {
  if (source.subpath === undefined) return checkout;
  const root = join(checkout, source.subpath);
  if (!existsSync(root)) {
    throw PragmaError.configError(
      `${redactUrl(source.url)} has no folder ${source.subpath}.`,
    );
  }
  if (!isInside(realpathSync(checkout), realpathSync(root))) {
    throw PragmaError.configError(
      `The subpath ${source.subpath} of ${redactUrl(source.url)} leads outside the repository.`,
    );
  }
  return root;
}
