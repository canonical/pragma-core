/**
 * The root directory of the installed distribution's package.
 *
 * Found from `package.url` (a module inside the package) as the OUTERMOST
 * ancestor whose `package.json` names the distribution's package. Outermost,
 * because an emitted build carries a copy of `package.json` inside `dist/`;
 * the real root is the one above it, from a source run and an installed one
 * alike.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installedDistribution } from "./registry.js";

/**
 * The distribution's package root.
 *
 * @returns The directory, or `undefined` when no ancestor's `package.json`
 *   names the package.
 * @note Impure — reads the `package.json` of each ancestor directory.
 */
export function packageRoot(): string | undefined {
  const { name, url } = installedDistribution().package;
  let root: string | undefined;
  let dir = dirname(fileURLToPath(url));
  for (;;) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        if (JSON.parse(readFileSync(manifest, "utf-8")).name === name) {
          root = dir;
        }
      } catch {
        // An unreadable package.json is not the package's; keep walking.
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return root;
    dir = parent;
  }
}
