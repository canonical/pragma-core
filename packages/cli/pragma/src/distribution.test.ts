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
import { distribution } from "../pragma.conf.js";
import {
  moduleReferences,
  stringLiterals,
} from "./testing/moduleReferences.js";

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

// A lint, not a sandbox: it catches the ways a module is ordinarily
// referenced, not a determined bypass (a joined path handed to createRequire,
// a spawned script).
/** Directories that hold no source of this package's own. */
const NOT_SOURCE = new Set(["node_modules", "dist", ".nx", "coverage"]);

/** Every script file of the package — root, `scripts/` and all of `src/`. */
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

const manifest = JSON.parse(
  readFileSync(join(packageRoot, "package.json"), "utf-8"),
) as { scripts: Record<string, string> };

/**
 * The root scripts this package may hold: its configuration, vitest's default
 * configuration, and any root file a `package.json` script names.
 */
const ALLOWED_ROOT = new Set([
  "pragma.conf.ts",
  "vitest.config.ts",
  ...Object.values(manifest.scripts).flatMap((command) =>
    command.split(/\s+/).filter((word) => /^[\w.-]+\.[mc]?[jt]s$/.test(word)),
  ),
]);

/** The subpaths prism's package exports, `*` patterns included. */
const prismExports: readonly RegExp[] = Object.keys(
  JSON.parse(
    readFileSync(
      createRequire(import.meta.url).resolve(
        "@canonical/prism-cli/package.json",
      ),
      "utf-8",
    ),
  ).exports,
).map(
  (subpath) =>
    new RegExp(
      `^${subpath.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace("*", "[\\w-]+")}$`,
    ),
);

/** The problems one file's references and literals have. */
function problemsOf(file: string, source: string): string[] {
  const problems: string[] = [];
  for (const { form, target } of moduleReferences(source)) {
    if (target === undefined) {
      problems.push(`${file}: a ${form} reference to a computed path`);
    } else if (target.startsWith(".")) {
      const resolved = resolve(packageRoot, dirname(file), target);
      if (relative(packageRoot, resolved).startsWith("..")) {
        problems.push(`${file}: ${target} leaves the package`);
      }
    } else if (target.startsWith("@canonical/prism-cli")) {
      const subpath = `.${target.slice("@canonical/prism-cli".length)}`;
      if (!prismExports.some((pattern) => pattern.test(subpath))) {
        problems.push(`${file}: ${target} is not an export of prism`);
      }
    }
  }
  for (const literal of stringLiterals(source)) {
    if (/\bprism\/(?:src|dist|scripts)\b/.test(literal)) {
      problems.push(`${file}: "${literal}" spells a path into prism`);
    }
  }
  return problems;
}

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

  it("loads code only from packages it depends on", () => {
    // Its generators' loaders and its checks' checkers run code from the
    // modules they name, so each must be a dependency this package ships
    // with, never a dev dependency or a module a project brings.
    const { dependencies } = JSON.parse(
      readFileSync(join(packageRoot, "package.json"), "utf-8"),
    ) as { dependencies: Record<string, string> };
    const loaded = moduleReferences(
      readFileSync(resolve(packageRoot, "pragma.conf.ts"), "utf-8"),
    )
      .filter(({ form }) => form === "dynamic")
      .map(({ target }) => target ?? "")
      .filter((target) => !target.startsWith("."));
    const checkers = (distribution.checks ?? []).map(
      (check) => check.checker.module,
    );
    expect(checkers).toEqual(["@canonical/anatomy-dsl"]);
    expect(
      [...loaded, ...checkers].filter((target) => !(target in dependencies)),
    ).toEqual([]);
  });

  it("holds no root script beyond its configuration and declared tooling", () => {
    const strays = scriptFiles()
      .filter((file) => !file.includes("/"))
      .filter((file) => !ALLOWED_ROOT.has(file));
    expect(strays).toEqual([]);
  });

  it("reaches prism only through the subpaths prism exports, in every file", () => {
    // This file's own samples (below) are not references.
    const self = relative(packageRoot, fileURLToPath(import.meta.url));
    const problems = scriptFiles()
      .filter((file) => file !== self)
      .flatMap((file) =>
        problemsOf(file, readFileSync(resolve(packageRoot, file), "utf-8")),
      );
    expect(problems).toEqual([]);
  });

  it("catches every form a reference can take", () => {
    const sample = [
      'import a from "./a.js";',
      'import "../../../side.js";',
      "import type { B } from './b.js';",
      'export { c } from "../../prism/src/c.js";',
      "export * from './d.mjs';",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the sample is source text holding a template literal.
      "const e = await import(`../${name}.js`);",
      'const f = import.meta.resolve("@canonical/prism-cli/internal");',
      'const g = new URL("../../../prism/src/g.ts", import.meta.url);',
      "const h = createRequire(import.meta.url).resolve(spec);",
      "/* import x from '../../../x.js' */",
      'const ok = import.meta.resolve("@canonical/prism-cli/testing/setup/xdg");',
    ].join("\n");
    expect(problemsOf("src/testing/sneak.ts", sample)).toEqual([
      "src/testing/sneak.ts: ../../../side.js leaves the package",
      "src/testing/sneak.ts: a dynamic reference to a computed path",
      "src/testing/sneak.ts: @canonical/prism-cli/internal is not an export of prism",
      "src/testing/sneak.ts: ../../../prism/src/g.ts leaves the package",
      "src/testing/sneak.ts: a require reference to a computed path",
      'src/testing/sneak.ts: "../../prism/src/c.js" spells a path into prism',
      'src/testing/sneak.ts: "../../../prism/src/g.ts" spells a path into prism',
    ]);
  });
});
