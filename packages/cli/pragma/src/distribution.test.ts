/**
 * This package is a distribution and nothing else: its data
 * (`pragma.conf.ts`, the generated snapshot), one entry that hands the data
 * to prism, and the tests of that data. These cases keep it that way.
 */

import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

/** Every file under `dir`, relative to the package root. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? filesUnder(path)
      : [relative(packageRoot, path)];
  });
}

/** Directories that hold no source of this package's own. */
const NOT_SOURCE = new Set(["node_modules", "dist", ".nx", "coverage"]);

/** Every script file of the package — `src/`, `scripts/` and root files. */
function scriptFiles(dir: string = packageRoot): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return NOT_SOURCE.has(entry.name) ? [] : scriptFiles(path);
    }
    return /\.(?:[mc]?ts|[mc]?js)$/.test(entry.name)
      ? [relative(packageRoot, path)]
      : [];
  });
}

/**
 * Every module specifier a file names: static `import … from`, side-effect
 * `import "…"`, `export … from`, dynamic `import()` and
 * `import.meta.resolve()`.
 */
function specifiersOf(source: string): string[] {
  const patterns = [
    /\b(?:import|export)\s[^;]*?\bfrom\s*["']([^"']+)["']/g,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\bimport\.meta\.resolve\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1] as string),
  );
}

/** The subpaths prism's package exports (`.`, `./run`, `./testing`, …). */
const prismExports: readonly string[] = Object.keys(
  JSON.parse(
    readFileSync(
      createRequire(import.meta.url).resolve(
        "@canonical/prism-cli/package.json",
      ),
      "utf-8",
    ),
  ).exports,
);

/** The value-import lines of a source file (type imports are erased). */
function valueImports(file: string): string[] {
  return readFileSync(resolve(packageRoot, file), "utf-8")
    .split("\n")
    .filter((line) => /^import (?!type\b)/.test(line));
}

describe("pragma is data and one entry (PROTECTED)", () => {
  it("holds no source file beyond its entry and its generated data", () => {
    // Tests and the test support under `src/testing/` assert the data; they
    // are not part of what ships as code.
    const sources = filesUnder(join(packageRoot, "src"))
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => !file.endsWith(".test.ts"))
      .filter((file) => !file.startsWith("src/testing/"))
      .sort();
    expect(sources).toEqual([
      "src/embedded/createSurface.generated.ts",
      "src/embedded/pack.generated.ts",
      "src/embedded/pack.index.generated.ts",
      "src/embedded/pack.manifest.generated.ts",
      "src/embedded/pack.stories.generated.ts",
      "src/index.ts",
    ]);
  });

  it("its entry imports only its data and the door into prism", () => {
    expect(valueImports("src/index.ts").sort()).toEqual([
      'import { distribution } from "../pragma.conf.js";',
      'import { run } from "@canonical/prism-cli/run";',
    ]);
  });

  it("its configuration is inert data — it imports nothing that runs", () => {
    // The entry imports it statically, so anything that ran at its load would
    // run on `--help`, `__complete` and `--version`. Its value imports are
    // data: its `package.json`, the generator surface and the two small
    // generated snapshot modules. (The generators and the graph payload load
    // through functions, only when a command needs them.)
    expect(valueImports("pragma.conf.ts").sort()).toEqual([
      'import pkg from "./package.json" with { type: "json" };',
      'import { generatorSurface } from "./src/embedded/createSurface.generated.js";',
      'import { manifestJson } from "./src/embedded/pack.manifest.generated.js";',
      'import { storiesJson } from "./src/embedded/pack.stories.generated.js";',
    ]);
    for (const generated of [
      "src/embedded/createSurface.generated.ts",
      "src/embedded/pack.manifest.generated.ts",
      "src/embedded/pack.stories.generated.ts",
    ]) {
      expect(
        readFileSync(resolve(packageRoot, generated), "utf-8"),
      ).not.toMatch(/^import (?!type\b)/m);
    }
  });

  it("reaches prism only through the subpaths prism exports", () => {
    const strays: string[] = [];
    // This file's own sample specifiers (below) are not imports.
    const self = relative(packageRoot, fileURLToPath(import.meta.url));
    for (const file of scriptFiles().filter((file) => file !== self)) {
      const source = readFileSync(resolve(packageRoot, file), "utf-8");
      for (const specifier of specifiersOf(source)) {
        if (specifier.startsWith(".")) {
          const target = resolve(packageRoot, dirname(file), specifier);
          if (relative(packageRoot, target).startsWith("..")) {
            strays.push(`${file}: ${specifier} leaves the package`);
          }
        } else if (specifier.startsWith("@canonical/prism-cli")) {
          const subpath = `.${specifier.slice("@canonical/prism-cli".length)}`;
          if (!prismExports.includes(subpath)) {
            strays.push(`${file}: ${specifier} is not an export of prism`);
          }
        }
      }
    }
    expect(strays).toEqual([]);
  });

  it("finds every form of specifier it guards", () => {
    expect(
      specifiersOf(
        [
          'import a from "./a.js";',
          'import "../side.js";',
          'import type { B } from "./b.js";',
          'export { c } from "../../prism/src/c.js";',
          'export * from "./d.mjs";',
          'const e = await import("../e.js");',
          'const f = import.meta.resolve("@canonical/prism-cli/f");',
          "import {\n  g,\n} from '../g.js';",
        ].join("\n"),
      ).sort(),
    ).toEqual(
      [
        "./a.js",
        "../side.js",
        "./b.js",
        "../../prism/src/c.js",
        "./d.mjs",
        "../e.js",
        "@canonical/prism-cli/f",
        "../g.js",
      ].sort(),
    );
  });
});
