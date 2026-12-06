/**
 * prism's package root, for the test support that names files in it.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * prism's package root: the outermost ancestor of this module whose
 * `package.json` names prism — the same from its source and from its emitted
 * copy under `dist/`, which carries a `package.json` of its own.
 */
export const PRISM_ROOT: string = (() => {
  let root: string | undefined;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const manifest = join(dir, "package.json");
    if (
      existsSync(manifest) &&
      JSON.parse(readFileSync(manifest, "utf-8")).name ===
        "@canonical/prism-cli"
    ) {
      root = dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (root === undefined) {
    throw new Error("perf globalSetup: prism's package root was not found");
  }
  return root;
})();
