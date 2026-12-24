import { cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";

/**
 * Copies what the surface scripts read of the package in `packageDir` into
 * `copyDir`: its manifest, its compiler configuration, `src/` and `surface/`.
 * `node_modules` is linked, not copied. The caller removes `copyDir`.
 *
 * `@canonical/ke` and `@canonical/ke-graphql` each carry this same file.
 *
 * @param packageDir - Absolute path of the package directory.
 * @param copyDir - Absolute path of the directory to fill; created when absent.
 */
export default function copyPackage(packageDir: string, copyDir: string): void {
  for (const name of [
    "package.json",
    "tsconfig.json",
    "tsconfig.build.json",
    "src",
    "surface",
  ]) {
    cpSync(join(packageDir, name), join(copyDir, name), { recursive: true });
  }
  symlinkSync(join(packageDir, "node_modules"), join(copyDir, "node_modules"));
}
