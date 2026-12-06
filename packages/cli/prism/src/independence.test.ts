/**
 * prism is the program, and a distribution is built on it — never the other
 * way round, not even in prism's own tests. A distribution's package depends
 * on prism; if prism reached back into one, the two would be one package
 * again under two names.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

/** Every TypeScript and JSON file prism holds, outside installed and built trees. */
function ownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (["node_modules", "dist", "coverage"].includes(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ownFiles(path);
    return /\.(ts|json)$/.test(entry.name) ? [path] : [];
  });
}

describe("prism depends on no distribution (PROTECTED)", () => {
  it("no file imports from, or names the package of, a sibling distribution", () => {
    const offenders = ownFiles(packageRoot).flatMap((file) => {
      const source = readFileSync(file, "utf-8");
      return [
        // A relative path that leaves this package for a sibling one.
        ...source.matchAll(/["'`](\.\.\/)+(\.\.\/)?pragma\/[^"'`]*["'`]/g),
        // The distribution's package name in an import or a manifest.
        ...source.matchAll(
          /["']@canonical\/pragma-cli(\/[^"']*)?["']\s*[:,)]/g,
        ),
        ...source.matchAll(/from\s+["']@canonical\/pragma-cli/g),
      ].map((match) => `${relative(packageRoot, file)}: ${match[0]}`);
    });
    expect(offenders).toEqual([]);
  });
});
