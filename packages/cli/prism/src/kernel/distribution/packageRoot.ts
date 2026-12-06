/**
 * The root directory of a package, found from a module inside it.
 *
 * The NEAREST ancestor whose `package.json` names the package, so a copy
 * installed inside another checkout of the same package resolves to itself.
 * One exception: an emitted build carries a copy of `package.json` in
 * `dist/`, so a match named `dist` whose parent names the same package
 * yields the parent.
 */

import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installedDistribution } from "./registry.js";

/** Whether `dir` holds a `package.json` naming `name`. */
function names(dir: string, name: string): boolean {
  const manifest = join(dir, "package.json");
  if (!existsSync(manifest)) return false;
  try {
    return JSON.parse(readFileSync(manifest, "utf-8")).name === name;
  } catch {
    // An unreadable package.json is not the package's.
    return false;
  }
}

/**
 * The root of the package `name` that holds the module at `url`.
 *
 * @param url - A module URL inside the package.
 * @param name - The package's name.
 * @returns The directory, or `undefined` when no ancestor names the package.
 * @note Impure — reads the `package.json` of each ancestor directory.
 */
export function packageRootOf(url: string, name: string): string | undefined {
  let dir = dirname(fileURLToPath(url));
  for (;;) {
    if (names(dir, name)) {
      const parent = dirname(dir);
      return basename(dir) === "dist" && names(parent, name) ? parent : dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * The installed distribution's package root, from `package.url`.
 *
 * @returns The directory, or `undefined` when none is found.
 * @note Impure — reads ancestor `package.json` files.
 */
export function packageRoot(): string | undefined {
  const { name, url } = installedDistribution().package;
  return packageRootOf(url, name);
}
