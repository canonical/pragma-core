/**
 * Git operations for cached package clones.
 *
 * Every call runs the system `git` through `execFileSync` with the default
 * `shell: false` and a fixed argument list, so refs and URLs are passed as
 * argv, never interpolated into a shell. Authentication is delegated entirely
 * to the user's git client (SSH keys, credential helpers) — zero custom auth.
 * Shallow fetches (`--depth 1`) keep checkouts cheap.
 *
 * What a repository can make git do is narrowed on every call:
 *
 * - A URL or ref that begins with `-` is refused before git runs, and every
 *   URL follows `--`, so neither can be read as an option.
 * - Only the `file`, `https` and `ssh` transports are allowed
 *   (`GIT_ALLOW_PROTOCOL`), which shuts out `ext::`, the transport that runs
 *   a command, and the unauthenticated `git://` and `http://`.
 * - Hooks are pointed at an empty path, submodules are never fetched, and
 *   large-file filters do not download, so no code the repository carries runs.
 * - When nobody can answer a prompt, git and ssh are told not to ask
 *   (`GIT_TERMINAL_PROMPT=0`, ssh `BatchMode`): a missing credential fails at
 *   once instead of hanging.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { canPrompt } from "../../interactivity.js";

/** The transports git may use. */
export const ALLOWED_GIT_PROTOCOLS = ["file", "https", "ssh"] as const;

/** The `-c` settings every git call carries. */
const HARDENING: readonly string[] = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "protocol.ext.allow=never",
  "-c",
  "submodule.recurse=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "advice.detachedHead=false",
];

/** Whether a ref looks like a commit SHA (7-40 hex chars). */
export function isSha(ref: string): boolean {
  return /^[0-9a-f]{7,40}$/.test(ref);
}

/**
 * Refuse a URL or ref git could read as an option.
 *
 * @param value - A URL, ref or path about to reach git's argv.
 * @param what - What it is, for the message.
 * @throws Error when it begins with `-` or holds a control character.
 */
export function assertGitArgument(value: string, what: string): void {
  if (value.startsWith("-")) {
    throw new Error(
      `The ${what} "${value}" begins with "-", which git would read as an option.`,
    );
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the check IS for control characters.
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`The ${what} holds a control character.`);
  }
}

/**
 * The environment git runs with.
 *
 * @returns The process environment plus the transport allowlist, and, when no
 *   one can answer a prompt, the settings that stop git and ssh from asking.
 * @note Impure — reads the environment and whether stdin is a terminal.
 */
function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: ALLOWED_GIT_PROTOCOLS.join(":"),
    GIT_LFS_SKIP_SMUDGE: "1",
  };
  if (!canPrompt()) {
    env.GIT_TERMINAL_PROMPT = "0";
    env.GCM_INTERACTIVE = "never";
    env.GIT_SSH_COMMAND ??= "ssh -o BatchMode=yes";
  }
  return env;
}

/** Run git in a directory, throwing on non-zero exit. */
function git(cwd: string, args: readonly string[]): void {
  execFileSync("git", [...HARDENING, ...args], {
    cwd,
    stdio: "pipe",
    env: gitEnv(),
  });
}

/** Run git and return trimmed stdout. */
function gitOutput(cwd: string, args: readonly string[]): string {
  return execFileSync("git", [...HARDENING, ...args], {
    cwd,
    stdio: "pipe",
    env: gitEnv(),
  })
    .toString()
    .trim();
}

/**
 * Clone a repository at a ref into a destination directory (must not exist).
 *
 * @param url - Git remote URL.
 * @param ref - Branch, tag, or commit SHA.
 * @param dest - Target directory.
 * @note Impure — runs git, writes the checkout.
 */
export function cloneRef(url: string, ref: string, dest: string): void {
  assertGitArgument(url, "git URL");
  assertGitArgument(ref, "git ref");
  mkdirSync(dirname(dest), { recursive: true });
  if (isSha(ref)) {
    // Shallow clone by SHA is unsupported — init + fetch the commit + checkout.
    mkdirSync(dest, { recursive: true });
    git(dest, ["init", "--quiet"]);
    git(dest, [
      "fetch",
      "--depth",
      "1",
      "--no-recurse-submodules",
      "--",
      url,
      ref,
    ]);
    git(dest, ["checkout", "--quiet", "FETCH_HEAD"]);
  } else {
    git(dirname(dest), [
      "clone",
      "--quiet",
      "--depth",
      "1",
      "--no-recurse-submodules",
      "--branch",
      ref,
      "--",
      url,
      dest,
    ]);
  }
}

/**
 * Fetch a ref into an existing cached clone and check it out.
 *
 * @returns The newly resolved HEAD commit.
 * @note Impure — runs git, updates the checkout.
 */
export function fetchRef(url: string, ref: string, dest: string): string {
  assertGitArgument(url, "git URL");
  assertGitArgument(ref, "git ref");
  git(dest, [
    "fetch",
    "--depth",
    "1",
    "--no-recurse-submodules",
    "--",
    url,
    ref,
  ]);
  git(dest, ["checkout", "--quiet", "FETCH_HEAD"]);
  return gitOutput(dest, ["rev-parse", "HEAD"]);
}

/** The resolved HEAD commit of a checkout. */
export function headCommit(dest: string): string {
  return gitOutput(dest, ["rev-parse", "HEAD"]);
}

/**
 * Fetch one revision of a repository into a NEW directory and check it out.
 *
 * `want` is what to ask the remote for: a full ref (`refs/tags/v1`,
 * `refs/heads/main`), `HEAD` for the default branch, or a commit SHA, which a
 * pinned fetch asks for directly.
 *
 * @param url - Git remote URL.
 * @param want - The ref or commit to fetch.
 * @param dest - The directory to create (must not exist).
 * @returns The full commit SHA that was checked out.
 * @note Impure — runs git, writes the checkout.
 */
export function fetchRevision(url: string, want: string, dest: string): string {
  assertGitArgument(url, "git URL");
  assertGitArgument(want, "git ref");
  mkdirSync(dest, { recursive: true });
  git(dest, ["init", "--quiet"]);
  git(dest, [
    "fetch",
    "--quiet",
    "--depth",
    "1",
    "--no-tags",
    "--no-recurse-submodules",
    "--",
    url,
    want,
  ]);
  const commit = gitOutput(dest, ["rev-parse", "FETCH_HEAD^{commit}"]);
  git(dest, ["checkout", "--quiet", "--detach", commit]);
  return commit;
}
