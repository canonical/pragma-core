// =============================================================================
// Where each entry can run, read from the JavaScript it runs: the main entry
// and the HTTP handler need nothing of a platform but the language and the
// web's own functions, the web entry adds Oxigraph's build for the web, and
// no build of Oxigraph is reached from anywhere else.
// =============================================================================

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import readEntryModules from "../../../scripts/readEntryModules.js";
import copyPackage from "../../../scripts/testing/copyPackage.js";

const packageDir = join(import.meta.dirname, "../../..");

/**
 * Lists what an entry takes from outside the package's own modules: the
 * modules it imports, and Node's `process`.
 */
async function listPlatformUses(dir: string, entry: string): Promise<string[]> {
  const modules = await readEntryModules(dir, entry);
  return modules.flatMap(({ path, text, specifiers }) => [
    ...specifiers
      .filter((specifier) => !specifier.startsWith("."))
      .map((specifier) => `${path} imports ${specifier}`),
    ...(/\bprocess\b/.test(text) ? [`${path} uses process`] : []),
  ]);
}

// Each test runs the compiler, which on a loaded machine can take longer than
// a test's default five seconds.
describe("the entries of the package", { timeout: 30_000 }, () => {
  it("reach the store from the main entry", async () => {
    // What the next test says of the main entry holds of createStore() only
    // while the main entry reaches it.
    const modules = await readEntryModules(packageDir, ".");
    expect(modules.map(({ path }) => path)).toContain("lib/createStore.js");
  });

  it.each([
    [".", []],
    ["./http", []],
    ["./web", ["web/startEngine.js imports oxigraph/web.js"]],
    [
      "./node",
      [
        "node/loadEngine.js imports oxigraph/node.js",
        "node/readSources.js imports node:fs",
        "node/readSources.js imports node:path",
      ],
    ],
  ])("take from outside the package, for %s: %j", async (entry, uses) => {
    expect(await listPlatformUses(packageDir, entry)).toEqual(uses);
  });

  it.each([
    ['import "node:fs";', "lib/createStore.js imports node:fs"],
    [
      "export const cwd = () => process.cwd();",
      "lib/createStore.js uses process",
    ],
    [
      'export const load = () => import("oxigraph");',
      "lib/createStore.js imports oxigraph",
    ],
  ])("are seen to take more when createStore() has: %s", async (line, use) => {
    const workDir = mkdtempSync(join(tmpdir(), "platform-"));
    try {
      const copy = join(workDir, "package");
      copyPackage(packageDir, copy);
      appendFileSync(join(copy, "src/lib/createStore.ts"), `\n${line}\n`);

      expect(await listPlatformUses(copy, ".")).toEqual([use]);
    } finally {
      rmSync(workDir, { recursive: true });
    }
  });
});
