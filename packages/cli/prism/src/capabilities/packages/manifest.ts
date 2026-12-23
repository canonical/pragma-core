/**
 * The package manifest, `prism.json`: the first draft of the base semantic
 * contract a package of definitions, data and skills is read by.
 *
 * Six keys and no more, each flat and named so that moving to another file
 * format later is a change of file, not of meaning:
 *
 * - `name` — the package's name, the key everything else refers to it by.
 * - `version` — its semantic version (`1.2.0`).
 * - `definitions`, `data`, `skills` — the folders holding its ontology (Turtle),
 *   its instance data (Turtle) and its skills (`<skill>/SKILL.md`), relative to
 *   the manifest. Each defaults to its own key.
 * - `dependencies` — other packages by name, each with a version range.
 *
 * An unknown key is an error, not ignored: a manifest that says more than the
 * contract would be read differently by the next tool that adds that key.
 */

import { posix } from "node:path";
import { PragmaError } from "../../kernel/error/index.js";
import { parseRange, parseVersion } from "./range.js";

/** The manifest's file name. */
export const MANIFEST_FILE = "prism.json";

/** The three folders a package may bring, in manifest order. */
export const FOLDER_KEYS = ["definitions", "data", "skills"] as const;

/** One of the three folder keys. */
export type FolderKey = (typeof FOLDER_KEYS)[number];

/** A package manifest, with its folder defaults applied. */
export interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly definitions: string;
  readonly data: string;
  readonly skills: string;
  /** Other packages by name, each with a version range. */
  readonly dependencies: Readonly<Record<string, string>>;
}

/** The keys a manifest may hold. */
const KEYS: ReadonlySet<string> = new Set([
  "name",
  "version",
  ...FOLDER_KEYS,
  "dependencies",
]);

/**
 * A package name: lowercase letters, digits, `.`, `_` and `-`, optionally
 * under one `@scope/`. The npm rule, so an npm package keeps its name; it can
 * never be a path (`..`, `/x`, `a/b/c`) or start with a dot.
 */
const NAME = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

/** The longest name accepted — npm's limit. */
const MAX_NAME = 214;

/**
 * Whether a string is a valid package name.
 *
 * @param name - The candidate.
 */
export function isPackageName(name: string): boolean {
  return name.length <= MAX_NAME && NAME.test(name);
}

/**
 * Check a folder value: a relative POSIX path that stays inside the package.
 *
 * @param value - The folder as written.
 * @returns The normalised folder.
 * @throws Error naming what is wrong.
 */
function checkFolder(value: string): string {
  if (value.length === 0) throw new Error("is empty");
  if (value.includes("\\") || value.includes("\0")) {
    throw new Error("must use forward slashes and no NUL");
  }
  if (posix.isAbsolute(value))
    throw new Error("must be relative to prism.json");
  const normal = posix.normalize(value).replace(/\/+$/, "");
  if (normal === "." || normal === "") {
    throw new Error(
      "must name a folder inside the package, not the package itself",
    );
  }
  if (normal === ".." || normal.startsWith("../")) {
    throw new Error("must stay inside the package");
  }
  return normal;
}

/**
 * Validate a parsed manifest.
 *
 * @param raw - The parsed JSON.
 * @param where - The file it came from, for the message.
 * @returns The manifest, with folder defaults applied.
 * @throws PragmaError CONFIG_ERROR naming every problem found.
 */
export function parseManifest(raw: unknown, where: string): PackageManifest {
  const problems: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw manifestError(where, ["the file must hold one JSON object"]);
  }
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KEYS.has(key)) {
      problems.push(
        `"${key}" is not a manifest key (the keys are ${[...KEYS].join(", ")})`,
      );
    }
  }

  const name = record.name;
  if (typeof name !== "string") problems.push('"name" must be a string');
  else if (!isPackageName(name)) {
    problems.push(
      `"name" "${name}" is not a package name: lowercase letters, digits, ".", "_" and "-", optionally under one "@scope/"`,
    );
  }

  const version = record.version;
  if (typeof version !== "string") problems.push('"version" must be a string');
  else if (parseVersion(version) === undefined) {
    problems.push(`"version" "${version}" is not a semantic version (1.2.0)`);
  }

  const folders: Record<FolderKey, string> = {
    definitions: "definitions",
    data: "data",
    skills: "skills",
  };
  for (const key of FOLDER_KEYS) {
    const value = record[key];
    if (value === undefined) continue;
    if (typeof value !== "string") {
      problems.push(`"${key}" must be a string`);
      continue;
    }
    try {
      folders[key] = checkFolder(value);
    } catch (error) {
      problems.push(`"${key}" ${(error as Error).message}`);
    }
  }

  const dependencies: Record<string, string> = {};
  const deps = record.dependencies;
  if (deps !== undefined) {
    if (typeof deps !== "object" || deps === null || Array.isArray(deps)) {
      problems.push(
        '"dependencies" must be an object of name to version range',
      );
    } else {
      for (const [dep, range] of Object.entries(deps)) {
        if (!isPackageName(dep)) {
          problems.push(`dependency "${dep}" is not a package name`);
        } else if (
          typeof range !== "string" ||
          parseRange(range) === undefined
        ) {
          problems.push(
            `dependency "${dep}" needs a version range (1.2.0, ^1.2.0, ~1.2.0, >=1.2.0 or *)`,
          );
        } else if (dep === name) {
          problems.push(`dependency "${dep}" is the package itself`);
        } else {
          dependencies[dep] = range;
        }
      }
    }
  }

  if (problems.length > 0) throw manifestError(where, problems);
  return {
    name: name as string,
    version: version as string,
    ...folders,
    dependencies,
  };
}

/**
 * The manifest `init` writes: all six keys, the folders at their defaults, so
 * a newcomer sees every key there is.
 *
 * @param name - The package name.
 * @returns The file's contents.
 */
export function manifestTemplate(name: string): string {
  return `${JSON.stringify(
    {
      name,
      version: "0.1.0",
      definitions: "definitions",
      data: "data",
      skills: "skills",
      dependencies: {},
    },
    null,
    2,
  )}\n`;
}

/** The error a broken manifest raises, with what a valid one looks like. */
function manifestError(
  where: string,
  problems: readonly string[],
): PragmaError {
  return PragmaError.configError(
    `${where} is not a valid package manifest: ${problems.join("; ")}.`,
    {
      recovery: {
        message: `A manifest holds "name" and "version", and optionally "definitions", "data", "skills" (folder names) and "dependencies": {"name": "version"}. For example: {"name": "my-package", "version": "0.1.0"}`,
      },
    },
  );
}
