/**
 * Records the public surface of the package in the current directory: replaces
 * its `surface/` directory with the files `readPublicSurface` returns. Run as
 * `bun run record:surface`; it is the only thing that writes `surface/`. The
 * directory is replaced only after the surface was read, so a compile error
 * leaves the recorded files as they were.
 *
 * `@canonical/ke` and `@canonical/ke-graphql` each carry this same file.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import readPublicSurface from "./readPublicSurface.js";

const packageDir = process.cwd();
const surfaceDir = join(packageDir, "surface");
const surface = await readPublicSurface(packageDir);
rmSync(surfaceDir, { recursive: true, force: true });
mkdirSync(surfaceDir);
for (const [fileName, text] of surface) {
  writeFileSync(join(surfaceDir, fileName), text);
}
