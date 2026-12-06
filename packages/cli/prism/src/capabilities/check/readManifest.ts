/**
 * Read a package's `prism.json`, the smallest reading that lets `check` say
 * whether it is well formed.
 *
 * The manifest names a package and its version, the three folders it keeps
 * definitions, data and skills in (each with a default), and the packages it
 * depends on. This reads the file and checks those six keys and their types,
 * and that a folder it names exists; it decides nothing else about packages.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The manifest's file name, at a package's root. */
export const MANIFEST_FILE = "prism.json";

/** The keys a manifest may hold. */
const KEYS = [
  "name",
  "version",
  "definitions",
  "data",
  "skills",
  "dependencies",
] as const;

/** The keys that name a folder of the package. */
const FOLDERS = ["definitions", "data", "skills"] as const;

/** What reading a package's manifest found. */
export type ManifestReading =
  | { readonly kind: "absent" }
  | { readonly kind: "read"; readonly problems: readonly string[] };

/**
 * Read and check a package's manifest.
 *
 * @param root - The package's root folder.
 * @returns `absent` when it has none, else every problem found (none when it
 *   is well formed).
 * @note Impure — reads the file and probes the folders it names.
 */
export function readManifest(root: string): ManifestReading {
  const path = join(root, MANIFEST_FILE);
  if (!existsSync(path)) return { kind: "absent" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch (error) {
    return {
      kind: "read",
      problems: [
        `${MANIFEST_FILE} is not JSON: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { kind: "read", problems: [`${MANIFEST_FILE} is not an object.`] };
  }
  const manifest = parsed as Record<string, unknown>;
  const problems: string[] = [];
  for (const key of Object.keys(manifest)) {
    if (!(KEYS as readonly string[]).includes(key)) {
      problems.push(`${MANIFEST_FILE} has a key it does not define: "${key}".`);
    }
  }
  for (const key of ["name", "version", ...FOLDERS] as const) {
    const value = manifest[key];
    if (value !== undefined && typeof value !== "string") {
      problems.push(`${MANIFEST_FILE} "${key}" is not a string.`);
    }
  }
  const dependencies = manifest.dependencies;
  if (
    dependencies !== undefined &&
    (typeof dependencies !== "object" ||
      dependencies === null ||
      Array.isArray(dependencies) ||
      Object.values(dependencies).some((value) => typeof value !== "string"))
  ) {
    problems.push(
      `${MANIFEST_FILE} "dependencies" is not an object of name to version.`,
    );
  }
  for (const key of FOLDERS) {
    const folder = manifest[key];
    if (typeof folder === "string" && !existsSync(join(root, folder))) {
      problems.push(
        `${MANIFEST_FILE} names a ${key} folder that does not exist: ${folder}.`,
      );
    }
  }
  return { kind: "read", problems };
}
