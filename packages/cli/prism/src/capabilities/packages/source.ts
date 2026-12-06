/**
 * Where a package comes from — a local path, a git repository, or npm — as the
 * plain data the lock file records, parsed from what `add` is given.
 *
 * The kind is read from the argument's spelling, by one fixed rule and no
 * guessing:
 *
 * - `npm:<name>` or `npm:<name>@<version or range>` is an npm package;
 * - anything holding `://` is a git repository (`https://`, `ssh://` or
 *   `file://`, optionally written `git+https://` and so on, as in a
 *   configuration's `packs`);
 * - everything else is a path to a folder.
 */

import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PragmaError } from "../../kernel/error/index.js";
import { ALLOWED_GIT_PROTOCOLS } from "../../kernel/runtime/refs/gitOps.js";
import { redactUrl } from "../../kernel/runtime/refs/index.js";
import { isPackageName } from "./manifest.js";
import { parseRange } from "./range.js";

/** A package's source, as the lock file records it. */
export type PackageSource =
  | {
      readonly kind: "path";
      /**
       * Relative to the folder holding the lock, with forward slashes, for a
       * project; absolute for the global set, which no one else reads.
       */
      readonly path: string;
    }
  | {
      readonly kind: "git";
      readonly url: string;
      /** At most one of `tag`, `branch`, `rev`; none follows the default branch. */
      readonly tag?: string;
      readonly branch?: string;
      /** A full commit SHA. */
      readonly rev?: string;
      /** The package's folder inside the repository. */
      readonly subpath?: string;
    }
  | {
      readonly kind: "npm";
      readonly name: string;
      /** A version or range; absent follows the `latest` dist-tag. */
      readonly range?: string;
    };

/** The git options `add` takes beside the source. */
export interface GitOptions {
  readonly tag?: string;
  readonly branch?: string;
  readonly rev?: string;
  readonly subpath?: string;
}

/**
 * A git ref name a user may pass: no leading `-` or `/`, no `..`, no
 * whitespace or the characters git forbids in ref names.
 */
const REF_NAME =
  /^(?![-/])(?!.*\.\.)(?!.*\/\/)(?!.*\/$)(?!.*\.lock$)[A-Za-z0-9._/+-]+$/;

/** A full commit SHA (SHA-1 or SHA-256 repositories). */
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Throw the input error every malformed source raises. */
function refuse(message: string): never {
  throw new PragmaError({
    code: "INVALID_INPUT",
    message: `Invalid source: ${message}.`,
  });
}

/**
 * Check a folder inside a repository: relative, forward slashes, staying in.
 *
 * @param subpath - The folder as given.
 * @returns It normalised.
 */
export function checkSubpath(subpath: string): string {
  const segments = subpath.replace(/\/+$/, "").split("/");
  if (
    subpath.length === 0 ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the check IS for control characters.
    /[\u0000-\u001f\u007f\\*?[\]!{}]/.test(subpath) ||
    subpath.startsWith(":") ||
    subpath.startsWith("-") ||
    subpath.startsWith("/") ||
    segments.some(
      (segment) => segment === "" || segment === "." || segment === "..",
    )
  ) {
    refuse(
      `--subpath "${subpath}" must be a folder inside the repository, written relative to its root: plain segments, no ".", "..", glob characters (* ? [ ] ! { }), leading ":" or "-", or control characters`,
    );
  }
  return segments.join("/");
}

/**
 * Check a git URL: an allowed transport, no option-looking text, and no
 * credential that would be written into a committed lock.
 *
 * @param url - The URL, without a `git+` prefix.
 * @returns The URL, its scheme lowercased.
 */
export function checkGitUrl(url: string): string {
  if (url.startsWith("-")) refuse(`the git URL "${url}" begins with "-"`);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the check IS for control characters.
  if (/[\u0000- \u007f]/.test(url)) {
    refuse("the git URL holds whitespace or a control character");
  }
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1]?.toLowerCase();
  if (
    scheme === undefined ||
    !(ALLOWED_GIT_PROTOCOLS as readonly string[]).includes(scheme)
  ) {
    refuse(
      `the git URL "${redactUrl(url)}" must use ${ALLOWED_GIT_PROTOCOLS.map((p) => `${p}://`).join(", ")}`,
    );
  }
  const authority = url.slice(scheme.length + 3).split("/")[0] ?? "";
  if (
    authority.includes("@") &&
    (scheme === "https" || authority.split("@")[0]?.includes(":"))
  ) {
    refuse(
      `the git URL "${redactUrl(url)}" carries a credential, which the lock file would record; let your git credential helper or ssh key supply it`,
    );
  }
  // The scheme is case-insensitive; written lowercase so every later check
  // (the transport allowlist, the file:// scope rule) reads one spelling.
  return `${scheme}${url.slice(scheme.length)}`;
}

/**
 * Parse an npm spec: `<name>` or `<name>@<version or range>`.
 *
 * @param spec - The text after `npm:`.
 */
function parseNpm(spec: string): PackageSource {
  const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
  const name = at === -1 ? spec : spec.slice(0, at);
  const range = at === -1 ? undefined : spec.slice(at + 1);
  if (!isPackageName(name)) refuse(`"${name}" is not an npm package name`);
  if (range !== undefined && parseRange(range) === undefined) {
    refuse(
      `"${range}" is not a version or range (1.2.0, ^1.2.0, ~1.2.0, >=1.2.0 or *)`,
    );
  }
  return { kind: "npm", name, ...(range === undefined ? {} : { range }) };
}

/**
 * Parse what `add` is given into a source.
 *
 * @param spec - The source argument.
 * @param git - The git options, which only a git source takes.
 * @param root - The folder a project lock records paths against, or
 *   `undefined` for the global set (paths stay absolute).
 * @param cwd - The directory a relative path is read from.
 * @returns The source, as the lock records it.
 * @throws PragmaError INVALID_INPUT on anything malformed.
 */
export function parseSource(
  spec: string,
  git: GitOptions,
  root: string | undefined,
  cwd: string,
): PackageSource {
  if (spec.length === 0) refuse("the source is empty");
  const isGit = spec.includes("://");
  const gitFlags = Object.entries(git).filter(
    ([, value]) => value !== undefined,
  );
  if (!isGit && gitFlags.length > 0) {
    refuse(
      `${gitFlags.map(([key]) => `--${key}`).join(", ")} only apply to a git source`,
    );
  }
  if (spec.startsWith("npm:")) return parseNpm(spec.slice("npm:".length));
  if (isGit) {
    const checked = checkGitUrl(spec.startsWith("git+") ? spec.slice(4) : spec);
    // A local repository in a project is recorded relative to the lock's
    // folder (`file:<path>`), like a path source, so the lock means the same
    // on every machine that checks the project out.
    const url =
      root !== undefined && checked.startsWith("file://")
        ? relativeFileUrl(checked, root)
        : checked;
    const refs = (["tag", "branch", "rev"] as const).filter(
      (key) => git[key] !== undefined,
    );
    if (refs.length > 1)
      refuse("give at most one of --tag, --branch and --rev");
    for (const key of ["tag", "branch"] as const) {
      const value = git[key];
      if (value !== undefined && !REF_NAME.test(value)) {
        refuse(`--${key} "${value}" is not a git ref name`);
      }
    }
    if (git.rev !== undefined && !FULL_SHA.test(git.rev)) {
      refuse(`--rev "${git.rev}" must be a full commit SHA`);
    }
    return {
      kind: "git",
      url,
      ...(git.tag === undefined ? {} : { tag: git.tag }),
      ...(git.branch === undefined ? {} : { branch: git.branch }),
      ...(git.rev === undefined ? {} : { rev: git.rev }),
      ...(git.subpath === undefined
        ? {}
        : { subpath: checkSubpath(git.subpath) }),
    };
  }
  if (spec.startsWith("-")) refuse(`the path "${spec}" begins with "-"`);
  const absolute = resolve(cwd, spec);
  if (root === undefined) return { kind: "path", path: absolute };
  const rel = relative(root, absolute);
  return { kind: "path", path: rel === "" ? "." : rel.split(sep).join("/") };
}

/**
 * A `file://` URL as the project records it: `file:` and the path relative to
 * the lock's folder, which must contain it.
 *
 * @param url - A `file://` URL.
 * @param root - The lock's folder.
 */
function relativeFileUrl(url: string, root: string): string {
  const absolute = fileURLToPath(url);
  const real = (path: string) =>
    existsSync(path) ? realpathSync(path) : resolve(path);
  const rel = relative(real(root), real(absolute));
  if (
    rel === "" ||
    rel === ".." ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel)
  ) {
    refuse(
      `the repository ${url} lies outside the project at ${root}, and a lock cannot name it on another machine; add it from its https:// or ssh:// URL, or vendor it into the project`,
    );
  }
  return `file:${rel.split(sep).join("/")}`;
}

/**
 * Whether a git URL is a project-relative local repository (`file:<path>`).
 *
 * @param url - The recorded URL.
 */
export function isRelativeFileUrl(url: string): boolean {
  return url.startsWith("file:") && !url.startsWith("file://");
}

/**
 * Check a project-relative repository URL read from a lock.
 *
 * @param url - `file:<path>`.
 * @returns It unchanged.
 */
export function checkRelativeFileUrl(url: string): string {
  const path = url.slice("file:".length);
  const normal = posix.normalize(path);
  if (
    path.length === 0 ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the check IS for control characters.
    /[\u0000-\u001f\u007f\\]/.test(path) ||
    posix.isAbsolute(path) ||
    normal === ".." ||
    normal.startsWith("../") ||
    path.startsWith("-")
  ) {
    refuse(`the repository ${url} must be a folder inside the project`);
  }
  return url;
}

/**
 * The URL git is given for a source: a project-relative local repository
 * resolved against the lock's folder; any other URL as recorded.
 *
 * @param source - A git source.
 * @param root - The lock's folder.
 */
export function remoteUrl(
  source: Extract<PackageSource, { kind: "git" }>,
  root: string,
): string {
  return isRelativeFileUrl(source.url)
    ? `file://${resolve(root, source.url.slice("file:".length))}`
    : source.url;
}

/**
 * The absolute folder a path source names.
 *
 * @param source - The path source.
 * @param root - The folder the lock records paths against.
 */
export function pathSourceDir(
  source: Extract<PackageSource, { kind: "path" }>,
  root: string,
): string {
  return isAbsolute(source.path) ? source.path : resolve(root, source.path);
}

/**
 * The source in one line, credentials redacted.
 *
 * @param source - The source.
 */
export function describeSource(source: PackageSource): string {
  switch (source.kind) {
    case "path":
      return source.path;
    case "npm":
      return `npm:${source.name}${source.range === undefined ? "" : `@${source.range}`}`;
    case "git": {
      const at =
        source.tag !== undefined
          ? ` tag ${source.tag}`
          : source.branch !== undefined
            ? ` branch ${source.branch}`
            : source.rev !== undefined
              ? ` rev ${source.rev.slice(0, 12)}`
              : "";
      const sub =
        source.subpath === undefined ? "" : ` subpath ${source.subpath}`;
      return `${redactUrl(source.url)}${at}${sub}`;
    }
  }
}
