/**
 * Git operations for cached package sources.
 *
 * Every call runs the system `git` through `execFileSync` with the default
 * `shell: false` and a fixed argument list, so refs and URLs are passed as
 * argv, never interpolated into a shell. Authentication is delegated entirely
 * to the user's git client (SSH keys, credential helpers) — zero custom auth.
 *
 * NO WORKING TREE IS EVER CHECKED OUT. A revision is fetched into a bare
 * object store, listed with `ls-tree`, and the files wanted are read as blobs
 * (`cat-file --batch`) and written by this module. So nothing a repository or
 * a user's configuration does to a checkout applies: no `.gitattributes`
 * (eol, working-tree-encoding), no `core.autocrlf`, no smudge filter, no
 * sparse pattern. The bytes are the commit's, on every machine.
 *
 * What else git may do is narrowed on every call:
 *
 * - A URL or ref that begins with `-` is refused before git runs, and the URL
 *   follows `--`, so neither can be read as an option.
 * - Only the `file`, `https` and `ssh` transports are allowed
 *   (`GIT_ALLOW_PROTOCOL`), which shuts out `ext::`, the transport that runs
 *   a command, and the unauthenticated `git://` and `http://`.
 * - The settings that run a program are overridden on every call
 *   ({@link HARDENING}); submodules are never fetched; objects are never
 *   fetched lazily (`GIT_NO_LAZY_FETCH`).
 * - When nobody can answer a prompt, git and ssh are told not to ask
 *   (`GIT_TERMINAL_PROMPT=0`, ssh `BatchMode`): a missing credential fails at
 *   once instead of hanging.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { canPrompt } from "../../interactivity.js";

/** The transports git may use. */
export const ALLOWED_GIT_PROTOCOLS = ["file", "https", "ssh"] as const;

/** The `-c` settings every git call carries. */
export const HARDENING: readonly string[] = [
  // No hook runs: not the user's global hooks, and none from a template.
  "-c",
  "core.hooksPath=/dev/null",
  // The transport that runs a command.
  "-c",
  "protocol.ext.allow=never",
  "-c",
  "submodule.recurse=false",
  // Programs git would start on its own, for a local fetch or a read.
  "-c",
  "core.fsmonitor=false",
  "-c",
  "uploadpack.packObjectsHook=",
  "-c",
  "core.alternateRefsCommand=",
  "-c",
  "core.gitProxy=",
  "-c",
  "protocol.version=2",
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
  env.GIT_NO_LAZY_FETCH = "1";
  if (!canPrompt()) {
    env.GIT_TERMINAL_PROMPT = "0";
    env.GCM_INTERACTIVE = "never";
    env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes";
  }
  return env;
}

/** Run git, throwing on non-zero exit; returns trimmed stdout. */
function git(cwd: string, args: readonly string[], input?: string): string {
  return gitBuffer(cwd, args, input).toString().trim();
}

/** Run git and return its raw stdout (blob content is binary). */
function gitBuffer(
  cwd: string,
  args: readonly string[],
  input?: string,
): Buffer {
  return execFileSync("git", [...HARDENING, ...args], {
    cwd,
    stdio: "pipe",
    env: gitEnv(),
    maxBuffer: 512 * 1024 * 1024,
    ...(input === undefined ? {} : { input }),
  });
}

/**
 * The HEAD commit of a working copy (the build's own repository).
 *
 * @param dest - A folder inside the working copy.
 * @returns The full commit SHA.
 */
export function headCommit(dest: string): string {
  return git(dest, ["-C", dest, "rev-parse", "HEAD"]);
}

/** One entry of a commit's tree, with its size when it is a blob. */
export interface TreeEntry {
  readonly mode: string;
  readonly type: string;
  readonly oid: string;
  /**
   * Bytes, or `-1` for an entry that is not a blob, or `Infinity` for a blob
   * the fetch did not bring because it is over the size filter.
   */
  readonly size: number;
  readonly path: string;
}

/** What {@link fetchRevision} writes, and what it may refuse first. */
export interface FetchOptions {
  /** Which tree paths to write; all when absent. */
  readonly include?: (path: string) => boolean;
  /**
   * Sees every included entry, sizes known, BEFORE any blob is read; throws
   * to refuse the revision.
   */
  readonly inspect?: (entries: readonly TreeEntry[]) => void;
  /**
   * Ask the server for no blob over this many bytes (`--filter=blob:limit`).
   * A server that does not support filters sends everything, and the
   * inspection still sees the sizes.
   */
  readonly blobLimit?: number;
}

/**
 * Fetch one revision and write the files it holds into a NEW folder, read
 * straight from git's objects: no checkout, so no attribute, filter or line
 * ending rule can change a byte.
 *
 * `want` is what to ask the remote for: a full ref (`refs/tags/v1`,
 * `refs/heads/main`), a short name the remote resolves, `HEAD` for the
 * default branch, or a commit SHA.
 *
 * @param url - Git remote URL.
 * @param want - The ref or commit to fetch.
 * @param dest - The folder to create and fill (must not exist).
 * @param options - Which paths to write, the inspection, the size filter.
 * @returns The full commit SHA the files come from.
 * @throws Whatever git or the inspection throws; nothing is left behind.
 * @note Impure — runs git, writes `dest`.
 */
export function fetchRevision(
  url: string,
  want: string,
  dest: string,
  options: FetchOptions = {},
): string {
  assertGitArgument(url, "git URL");
  assertGitArgument(want, "git ref");
  const objects = `${dest}.objects`;
  mkdirSync(objects, { recursive: true });
  try {
    git(objects, [
      "init",
      "--bare",
      "--quiet",
      `--object-format=${objectFormat(objects, url, want)}`,
      "--",
      objects,
    ]);
    const repo = [`--git-dir=${objects}`];
    git(objects, [...repo, "remote", "add", "--", "origin", url]);
    const fetch = (limit?: number): void => {
      git(objects, [
        ...(limit === undefined
          ? []
          : [
              "-c",
              "remote.origin.promisor=true",
              "-c",
              `remote.origin.partialclonefilter=blob:limit=${limit}`,
            ]),
        // Check every object received: git refuses a tree whose entry names
        // `..`, `.git` or another path a checkout could be steered by.
        "-c",
        "fetch.fsckObjects=true",
        "-c",
        "transfer.fsckObjects=true",
        ...repo,
        "fetch",
        "--quiet",
        "--depth",
        "1",
        "--no-tags",
        "--no-recurse-submodules",
        ...(limit === undefined ? [] : [`--filter=blob:limit=${limit}`]),
        "origin",
        want,
      ]);
    };
    if (options.blobLimit === undefined) fetch();
    else {
      try {
        fetch(options.blobLimit);
      } catch {
        fetch();
      }
    }
    const commit = git(objects, [
      ...repo,
      "rev-parse",
      "--verify",
      "--end-of-options",
      "FETCH_HEAD^{commit}",
    ]);
    const listing = gitBuffer(objects, [
      ...repo,
      "ls-tree",
      "-r",
      "-z",
      "--full-tree",
      commit,
    ]).toString();
    const listed = listing
      .split("\0")
      .filter((line) => line.length > 0)
      .map((line) => {
        const tab = line.indexOf("\t");
        const [mode = "", type = "", oid = ""] = line.slice(0, tab).split(" ");
        return { mode, type, oid, path: line.slice(tab + 1) };
      })
      .filter((entry) => options.include?.(entry.path) ?? true);
    for (const entry of listed) checkTreePath(entry.path);
    const blobs = listed.filter((entry) => entry.type === "blob");
    const sizes = new Map<string, number>();
    if (blobs.length > 0) {
      const check = git(
        objects,
        [...repo, "cat-file", "--batch-check=%(objectname) %(objectsize)"],
        `${blobs.map((b) => b.oid).join("\n")}\n`,
      );
      for (const line of check.split("\n")) {
        const [oid = "", size = ""] = line.split(" ");
        sizes.set(
          oid,
          size === "missing" ? Number.POSITIVE_INFINITY : Number(size),
        );
      }
    }
    const entries: TreeEntry[] = listed.map((entry) => ({
      ...entry,
      size:
        entry.type === "blob"
          ? (sizes.get(entry.oid) ?? Number.POSITIVE_INFINITY)
          : -1,
    }));
    options.inspect?.(entries);
    writeBlobs(
      objects,
      repo,
      entries.filter((e) => e.type === "blob" && e.mode !== "120000"),
      dest,
    );
    return commit;
  } catch (error) {
    rmSync(dest, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(objects, { recursive: true, force: true });
  }
}

/**
 * Refuse a tree path that is not plain segments: an empty segment, `.`, `..`,
 * `.git` in any case, a backslash, or a control character (newline and NUL
 * included). A path is refused, never normalised, so no entry can be steered
 * onto another's place (`a/../prism.json`).
 *
 * @param path - The path as the tree names it.
 * @throws Error naming it.
 */
export function checkTreePath(path: string): void {
  const bad =
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the check IS for control characters.
    /[\u0000-\u001f\u007f\\]/.test(path) ||
    path
      .split("/")
      .some(
        (segment) =>
          segment === "" ||
          segment === "." ||
          segment === ".." ||
          segment.toLowerCase() === ".git",
      );
  if (bad) {
    throw new Error(
      `the tree path ${JSON.stringify(path)} is not a plain relative path (no empty, ".", ".." or ".git" segment, backslash or control character)`,
    );
  }
}

/**
 * The object format of the remote's revision: `sha256` when the commit asked
 * for, or the ref the remote advertises, is a 64-hex name; `sha1` otherwise.
 * The bare store is initialised to match, since git cannot fetch across
 * formats.
 */
function objectFormat(
  cwd: string,
  url: string,
  want: string,
): "sha1" | "sha256" {
  if (/^[0-9a-f]{64}$/.test(want)) return "sha256";
  if (/^[0-9a-f]{40}$/.test(want)) return "sha1";
  const advertised =
    git(cwd, ["ls-remote", "--", url, want]).split(/\s/)[0] ?? "";
  return advertised.length === 64 ? "sha256" : "sha1";
}

/** Read the blobs in one `cat-file --batch` and write each to its path. */
function writeBlobs(
  objects: string,
  repo: readonly string[],
  blobs: readonly TreeEntry[],
  dest: string,
): void {
  mkdirSync(dest, { recursive: true });
  if (blobs.length === 0) return;
  const out = gitBuffer(
    objects,
    [...repo, "cat-file", "--batch"],
    `${blobs.map((b) => b.oid).join("\n")}\n`,
  );
  const root = resolve(dest);
  let at = 0;
  for (const blob of blobs) {
    const eol = out.indexOf(0x0a, at);
    const [, , size = ""] = out.subarray(at, eol).toString().split(" ");
    const length = Number(size);
    if (!Number.isSafeInteger(length))
      throw new Error(`git cannot read ${blob.path}`);
    const content = out.subarray(eol + 1, eol + 1 + length);
    at = eol + 1 + length + 1;
    checkTreePath(blob.path);
    const target = resolve(root, ...blob.path.split("/"));
    if (!target.startsWith(`${root}${sep}`)) {
      throw new Error(
        `the tree path ${JSON.stringify(blob.path)} leaves the package`,
      );
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, { mode: 0o644, flag: "wx" });
  }
}
