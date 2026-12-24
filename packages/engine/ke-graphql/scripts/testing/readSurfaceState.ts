import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the name, size and write time of every file under `surface/` of the
 * package in `packageDir`, so that a test can hold that nothing wrote there.
 *
 * `@canonical/ke` and `@canonical/ke-graphql` each carry this same file.
 *
 * @param packageDir - Absolute path of the package directory.
 * @returns One `<name> <size> <write time>` item per file.
 */
export default function readSurfaceState(packageDir: string): string[] {
  const surfaceDir = join(packageDir, "surface");
  return readdirSync(surfaceDir).map((name) => {
    const { size, mtimeMs } = statSync(join(surfaceDir, name));
    return `${name} ${size} ${mtimeMs}`;
  });
}
