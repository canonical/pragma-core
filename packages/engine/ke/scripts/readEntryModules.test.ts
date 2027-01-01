import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import readEntryModules from "./readEntryModules.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** Removed after each test, with everything created under it. */
let workDir: string;
/** The directory the reader is given as the system's temporary directory. */
let emitRoot: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "read-entry-modules-"));
  emitRoot = mkdtempSync(join(workDir, "tmp-"));
  vi.stubEnv("TMPDIR", emitRoot);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(workDir, { recursive: true });
});

/** Writes a package with these files under `src/`, and returns its directory. */
function writePackage(files: Record<string, string>): string {
  const dir = join(workDir, "package");
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      type: "module",
      exports: {
        ".": { import: "./dist/esm/index.js" },
        "./other": { import: "./dist/esm/other/index.js" },
      },
    }),
  );
  writeFileSync(
    join(dir, "tsconfig.build.json"),
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        target: "ES2023",
        types: ["node"],
        rootDir: "src",
        outDir: "dist/esm",
        declaration: true,
        declarationDir: "dist/types",
      },
      include: ["src/**/*.ts"],
    }),
  );
  symlinkSync(join(packageDir, "node_modules"), join(dir, "node_modules"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, "src", path)), { recursive: true });
    writeFileSync(join(dir, "src", path), text);
  }
  return dir;
}

// Each test runs the compiler, which on a loaded machine can take longer than
// a test's default five seconds.
describe("readEntryModules", { timeout: 30_000 }, () => {
  it("follows what an entry imports, exports from and imports when it runs", async () => {
    const dir = writePackage({
      "index.ts": `import { a } from "./a.js";
export * from "./b/index.js";
export const later = () => import("./c.js");
const own = a;
export { own };`,
      "a.ts": `import "node:fs";
export const a = 1;`,
      "b/index.ts": `export { a as b } from "../a.js";`,
      "c.ts": `import { later } from "./index.js";
export const c = later;`,
      "unreached.ts": `import "node:os";`,
    });

    const modules = await readEntryModules(dir, ".");

    expect(
      modules.map(({ path, specifiers }) => ({ path, specifiers })),
    ).toEqual([
      { path: "index.js", specifiers: ["./a.js", "./b/index.js", "./c.js"] },
      { path: "a.js", specifiers: ["node:fs"] },
      { path: "b/index.js", specifiers: ["../a.js"] },
      { path: "c.js", specifiers: ["./index.js"] },
    ]);
  });

  it("reads the entry it is asked for", async () => {
    const dir = writePackage({
      "index.ts": `import "node:fs";`,
      "other/index.ts": `import "node:path";`,
    });

    expect(await readEntryModules(dir, "./other")).toEqual([
      {
        path: "other/index.js",
        text: expect.stringContaining('import "node:path";'),
        specifiers: ["node:path"],
      },
    ]);
  });

  it("leaves out comments and imports of types, which do not run", async () => {
    const dir = writePackage({
      "index.ts": `import type { Stats } from "node:fs";
// Reads process.cwd().
export const size = (stats: Stats) => stats.size;`,
    });

    expect(await readEntryModules(dir, ".")).toEqual([
      {
        path: "index.js",
        text: "export const size = (stats) => stats.size;\n",
        specifiers: [],
      },
    ]);
  });

  it("refuses an import() whose module cannot be read", async () => {
    const dir = writePackage({
      "index.ts": `const name = "node:fs";
export const load = () => import(name);`,
    });

    await expect(readEntryModules(dir, ".")).rejects.toThrow(
      "index.js calls import() with something else than a string literal.",
    );
  });

  it("throws with the compiler's output when the sources do not compile", async () => {
    const dir = writePackage({ "index.ts": `export const a: string = 1;` });

    await expect(readEntryModules(dir, ".")).rejects.toThrow(
      /^The compiler could not emit the modules of .+TS2322/s,
    );
  });

  it("removes what it emits, and leaves dist/ alone", async () => {
    const dir = writePackage({ "index.ts": "export const a = 1;" });
    const before = readdirSync(dir);

    await readEntryModules(dir, ".");

    expect(readdirSync(dir)).toEqual(before);
    expect(readdirSync(emitRoot)).toEqual([]);
  });
});
