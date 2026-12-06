/**
 * The files a package brings, read safely, and the content hash that pins a
 * path source.
 *
 * A package is its manifest plus every regular file under its three folders.
 * Reading it follows no link and leaves no folder:
 *
 * - a symbolic link anywhere in a folder is refused, as is a folder (or the
 *   manifest) that resolves outside the package;
 * - an entry that is neither a file nor a folder (a device, a socket, a FIFO)
 *   is refused;
 * - entries whose name begins with `.` are skipped, unread (`.git`, editor
 *   files);
 * - sizes are bounded before anything is read — per file, in total, and in
 *   count — from `lstat`, so an enormous or sparse file is refused unread.
 *
 * The content hash is SHA-256 over one line per file, in code-unit order of
 * the file's path relative to the package (`/`-separated): the path, a NUL,
 * the file's own SHA-256 in hex, and a newline. It is written `sha256-<hex>`.
 * Moving, renaming, adding or changing any file the package brings changes it;
 * a dot-entry or anything outside the folders does not.
 */

import { createHash } from "node:crypto";
import {
  type Dirent,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { PragmaError } from "../../kernel/error/index.js";
import {
  FOLDER_KEYS,
  MANIFEST_FILE,
  type PackageManifest,
  parseManifest,
} from "./manifest.js";

/** How much one package may bring. */
export interface PackageLimits {
  /** The largest single file, in bytes. */
  readonly maxFileBytes: number;
  /** All files together, in bytes. */
  readonly maxTotalBytes: number;
  /** How many files. */
  readonly maxFiles: number;
}

/** The limits every package is read under. */
export const PACKAGE_LIMITS: PackageLimits = {
  maxFileBytes: 32 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
  maxFiles: 20_000,
};

/** The largest manifest read, in bytes. */
const MAX_MANIFEST_BYTES = 64 * 1024;

/** One file a package brings. */
export interface PackageFile {
  /** Relative to the package root, `/`-separated. */
  readonly path: string;
  readonly absolute: string;
  readonly size: number;
}

/** A package read from disk: its manifest and files. */
export interface PackageContents {
  readonly root: string;
  readonly manifest: PackageManifest;
  readonly files: readonly PackageFile[];
}

/** Throw the error a package that breaks the reading rules raises. */
function unsafe(root: string, message: string): never {
  throw PragmaError.configError(
    `The package at ${root} cannot be read: ${message}.`,
  );
}

/** Whether `inner` is `outer` or lies inside it (both real paths). */
export function isInside(outer: string, inner: string): boolean {
  return inner === outer || inner.startsWith(`${outer}${sep}`);
}

/**
 * Read and validate a package's manifest.
 *
 * @param root - The package folder.
 * @returns The manifest.
 * @throws PragmaError CONFIG_ERROR when the folder has no manifest (with what
 *   to write), or when it is not a plain file, too large, or invalid.
 * @note Impure — reads the filesystem.
 */
export function readPackageManifest(root: string): PackageManifest {
  const path = join(root, MANIFEST_FILE);
  let stat: ReturnType<typeof lstatSync>;
  try {
    stat = lstatSync(path);
  } catch {
    throw PragmaError.configError(
      `${root} has no ${MANIFEST_FILE}, so it is not a package.`,
      {
        recovery: {
          message: `Write a ${MANIFEST_FILE} in that folder holding at least {"name": "<package name>", "version": "0.1.0"}; its Turtle goes in definitions/ and data/, its skills in skills/.`,
        },
      },
    );
  }
  if (!stat.isFile()) unsafe(root, `${MANIFEST_FILE} is not a plain file`);
  if (stat.size > MAX_MANIFEST_BYTES) {
    unsafe(root, `${MANIFEST_FILE} is larger than ${MAX_MANIFEST_BYTES} bytes`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8"));
  } catch (error) {
    throw PragmaError.configError(
      `${path} is not valid JSON: ${(error as Error).message}`,
    );
  }
  return parseManifest(raw, path);
}

/**
 * Read a package: its manifest and every file its folders hold.
 *
 * @param root - The package folder.
 * @param limits - The size bounds.
 * @returns The manifest and the files, sorted by path.
 * @throws PragmaError CONFIG_ERROR when any reading rule is broken.
 * @note Impure — reads the filesystem.
 */
export function readPackage(
  root: string,
  limits: PackageLimits = PACKAGE_LIMITS,
): PackageContents {
  const real = realpathSync(root);
  const manifest = readPackageManifest(root);
  const files = new Map<string, PackageFile>();
  let total = 0;
  const add = (absolute: string, size: number): void => {
    const path = relative(real, absolute).split(sep).join("/");
    if (files.has(path)) return;
    if (size > limits.maxFileBytes) {
      unsafe(
        root,
        `${path} is ${size} bytes, over the ${limits.maxFileBytes}-byte limit for one file`,
      );
    }
    total += size;
    if (total > limits.maxTotalBytes) {
      unsafe(
        root,
        `its files exceed the ${limits.maxTotalBytes}-byte limit for a package`,
      );
    }
    if (files.size >= limits.maxFiles) {
      unsafe(root, `it holds more than ${limits.maxFiles} files`);
    }
    files.set(path, { path, absolute, size });
  };

  add(join(real, MANIFEST_FILE), lstatSync(join(real, MANIFEST_FILE)).size);

  const walk = (dir: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      unsafe(root, `${relative(real, dir)} cannot be listed`);
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const absolute = join(dir, entry.name);
      const shown = relative(real, absolute).split(sep).join("/");
      const stat = lstatSync(absolute);
      if (stat.isSymbolicLink()) {
        unsafe(
          root,
          `${shown} is a symbolic link, and a package holds plain files only`,
        );
      }
      if (stat.isDirectory()) walk(absolute);
      else if (stat.isFile()) add(absolute, stat.size);
      else unsafe(root, `${shown} is not a file or a folder`);
    }
  };

  for (const key of FOLDER_KEYS) {
    const dir = join(real, manifest[key]);
    if (!existsSync(dir)) continue;
    if (lstatSync(dir).isSymbolicLink() || !isInside(real, realpathSync(dir))) {
      unsafe(
        root,
        `its "${key}" folder ${manifest[key]} leads outside the package`,
      );
    }
    if (!lstatSync(dir).isDirectory()) {
      unsafe(root, `its "${key}" folder ${manifest[key]} is not a folder`);
    }
    walk(dir);
  }

  return {
    root: real,
    manifest,
    files: [...files.values()].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    ),
  };
}

/**
 * The content hash of a package's files.
 *
 * @param files - The files, as {@link readPackage} returns them.
 * @returns `sha256-<hex>`.
 * @note Impure — reads each file.
 */
export function contentHash(files: readonly PackageFile[]): string {
  const hash = createHash("sha256");
  const sorted = [...files].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  for (const file of sorted) {
    const digest = createHash("sha256")
      .update(readFileSync(file.absolute))
      .digest("hex");
    hash.update(`${file.path}\0${digest}\n`);
  }
  return `sha256-${hash.digest("hex")}`;
}

/**
 * The Turtle files a package contributes to the graph — those under its
 * `definitions` and `data` folders — labelled `<name>/<path>`, sorted.
 *
 * @param contents - The package, as {@link readPackage} returns it.
 * @returns The labelled sources.
 * @note Impure — reads each file.
 */
export function turtleSources(
  contents: PackageContents,
): { path: string; content: string }[] {
  const folders = [contents.manifest.definitions, contents.manifest.data];
  return contents.files
    .filter(
      (file) =>
        file.path.endsWith(".ttl") &&
        folders.some((folder) => file.path.startsWith(`${folder}/`)),
    )
    .map((file) => ({
      path: `${contents.manifest.name}/${file.path}`,
      content: readFileSync(file.absolute, "utf-8"),
    }));
}
