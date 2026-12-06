/**
 * This package is a distribution and nothing else: its data
 * (`pragma.conf.ts`, the generated snapshot), one entry that hands the data
 * to prism, and the tests of that data. These cases keep it that way.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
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
});
