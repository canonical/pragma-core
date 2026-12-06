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
import { dirname, join } from "node:path";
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
 * The variables git may inherit from the caller. Everything else is dropped —
 * every `GIT_*` above all: a caller running inside a hook, `rebase -x` or an
 * editor can carry `GIT_DIR`, `GIT_WORK_TREE` or `GIT_INDEX_FILE`, which would
 * point a fetch at the USER'S repository.
 */
const INHERITED = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  "TERM",
  "SSH_AUTH_SOCK",
  "SSH_AGENT_PID",
  "DISPLAY",
  "XDG_CONFIG_HOME",
  "XDG_RUNTIME_DIR",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
]);

/**
 * The environment git runs with: the allowlisted variables and `LC_*`, the
 * transport allowlist, and, when no one can answer a prompt, the settings that
 * stop git and ssh from asking.
 *
 * The user's own git configuration (`~/.gitconfig`, the system file) is still
 * read: it holds the credential helpers and proxy settings https and ssh need,
 * and it is the user's, not the repository's. What a repository could make it
 * do is overridden on every call (`HARDENING`).
 *
 * @returns The environment.
 * @note Impure — reads the environment and whether stdin is a terminal.
 */
export function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (INHERITED.has(key) || key.startsWith("LC_")) env[key] = value;
  }
  env.GIT_ALLOW_PROTOCOL = ALLOWED_GIT_PROTOCOLS.join(":");
  env.GIT_LFS_SKIP_SMUDGE = "1";
  if (!canPrompt()) {
    env.GIT_TERMINAL_PROMPT = "0";
    env.GCM_INTERACTIVE = "never";
    env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes";
  }
  return env;
}

/**
 * The arguments that bind a command to ONE repository, so git never discovers
 * another one from the working directory or the environment.
 */
function inRepo(dest: string): string[] {
  return [`--git-dir=${join(dest, ".git")}`, `--work-tree=${dest}`];
}

/** Run git, throwing on non-zero exit. */
function git(cwd: string, args: readonly string[], input?: string): string {
  return execFileSync("git", [...HARDENING, ...args], {
    cwd,
    stdio: "pipe",
    env: gitEnv(),
    ...(input === undefined ? {} : { input }),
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
    git(dest, ["init", "--quiet", "--", dest]);
    git(dest, [
      ...inRepo(dest),
      "fetch",
      "--depth",
      "1",
      "--no-recurse-submodules",
      "--",
      url,
      ref,
    ]);
    git(dest, [...inRepo(dest), "checkout", "--quiet", "FETCH_HEAD"]);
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
    ...inRepo(dest),
    "fetch",
    "--depth",
    "1",
    "--no-recurse-submodules",
    "--",
    url,
    ref,
  ]);
  git(dest, [...inRepo(dest), "checkout", "--quiet", "FETCH_HEAD"]);
  return headCommit(dest);
}

/** The resolved HEAD commit of a checkout. */
export function headCommit(dest: string): string {
  return git(dest, [...inRepo(dest), "rev-parse", "HEAD"]);
}

/** One entry of a commit's tree, as `ls-tree -r -l` lists it. */
export interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  /** Bytes, or `-1` for an entry that is not a blob. */
  readonly size: number;
  readonly path: string;
}

/**
 * Fetch one revision of a repository into a NEW directory and check it out.
 *
 * `want` is what to ask the remote for: a full ref (`refs/tags/v1`,
 * `refs/heads/main`), `HEAD` for the default branch, or a commit SHA, which a
 * pinned fetch asks for directly. Before anything is written to the working
 * tree, `inspect` sees the commit's tree under `subpath` (from `ls-tree`, sizes
 * included) and may throw to refuse it; then only `subpath` is checked out.
 *
 * @param url - Git remote URL.
 * @param want - The ref or commit to fetch.
 * @param dest - The directory to create (must not exist).
 * @param options - The folder to check out and the tree check.
 * @returns The full commit SHA that was checked out.
 * @note Impure — runs git, writes the checkout.
 */
export function fetchRevision(
  url: string,
  want: string,
  dest: string,
  options: {
    readonly subpath?: string;
    readonly inspect?: (entries: readonly TreeEntry[]) => void;
  } = {},
): string {
  assertGitArgument(url, "git URL");
  assertGitArgument(want, "git ref");
  mkdirSync(dest, { recursive: true });
  git(dest, ["init", "--quiet", "--", dest]);
  const repo = inRepo(dest);
  git(dest, [
    ...repo,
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
  const commit = git(dest, [
    ...repo,
    "rev-parse",
    "--verify",
    "FETCH_HEAD^{commit}",
  ]);
  const scope = options.subpath === undefined ? [] : [options.subpath];
  const listing = execFileSync(
    "git",
    [
      ...HARDENING,
      ...repo,
      "ls-tree",
      "-r",
      "-l",
      "-z",
      commit,
      "--",
      ...scope,
    ],
    { cwd: dest, stdio: "pipe", env: gitEnv(), maxBuffer: 256 * 1024 * 1024 },
  ).toString();
  const entries = listing
    .split("\0")
    .filter((line) => line.length > 0)
    .map((line): TreeEntry => {
      const tab = line.indexOf("\t");
      const [mode = "", type = "", , size = "-"] = line
        .slice(0, tab)
        .split(/\s+/);
      return {
        mode,
        type,
        size: size === "-" ? -1 : Number(size),
        path: line.slice(tab + 1),
      };
    });
  options.inspect?.(entries);
  if (options.subpath !== undefined) {
    git(
      dest,
      [...repo, "sparse-checkout", "set", "--no-cone", "--stdin"],
      `/${options.subpath}/\n`,
    );
  }
  git(dest, [...repo, "checkout", "--quiet", "--detach", commit]);
  return commit;
}
