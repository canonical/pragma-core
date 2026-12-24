import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import readPublicSurface from "./readPublicSurface.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** Removed after each test, with everything created under it. */
let workDir: string;
/** The directory the reader is given as the system's temporary directory. */
let emitRoot: string;

/** Copies what the reader reads of this package to a directory of its own. */
function copyPackage(): string {
  const copy = join(workDir, "package");
  for (const name of [
    "package.json",
    "tsconfig.json",
    "tsconfig.build.json",
    "src",
  ]) {
    cpSync(join(packageDir, name), join(copy, name), { recursive: true });
  }
  symlinkSync(join(packageDir, "node_modules"), join(copy, "node_modules"));
  return copy;
}

/** The exported names an entry file lists, with their `type ` marks. */
function namesIn(text: string | undefined): string[] {
  return (text ?? "").split("\n").filter((line) => /^\S/.test(line));
}

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "read-public-surface-"));
  emitRoot = mkdtempSync(join(workDir, "tmp-"));
  vi.stubEnv("TMPDIR", emitRoot);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(workDir, { recursive: true });
});

// Each test runs the compiler once or twice over the whole package, which
// takes seconds when the machine is busy with other packages' tests.
describe("readPublicSurface", { timeout: 60_000 }, () => {
  it("returns one file per exports entry and the unexported types", async () => {
    const manifest = JSON.parse(
      readFileSync(join(packageDir, "package.json"), "utf8"),
    );
    const expected = Object.keys(manifest.exports).map((key) =>
      key === "." ? "root.txt" : `${key.slice(2)}.txt`,
    );

    const surface = await readPublicSurface(packageDir);

    expect([...surface.keys()]).toEqual([...expected, "unexported-types.txt"]);
    for (const text of surface.values()) {
      expect(text === "" || text.endsWith("\n")).toBe(true);
    }
    for (const fileName of expected) {
      const names = namesIn(surface.get(fileName));
      expect(names.length).toBeGreaterThan(0);
      expect(names).toEqual(
        [...names].sort((a, b) =>
          a.replace(/^type /, "") < b.replace(/^type /, "") ? -1 : 1,
        ),
      );
    }
  });

  it("names a deeper entry with dots and lists each declaration of a name", async () => {
    const copy = copyPackage();
    const manifest = JSON.parse(
      readFileSync(join(copy, "package.json"), "utf8"),
    );
    manifest.exports["./deep/er"] = {
      types: "./dist/types/deep/er/index.d.ts",
    };
    writeFileSync(join(copy, "package.json"), JSON.stringify(manifest));
    const deep = join(copy, "src", "deep", "er");
    mkdirSync(deep, { recursive: true });
    writeFileSync(
      join(deep, "index.ts"),
      [
        "export function twice(value: string): string;",
        "export function twice(value: number): number;",
        "export function twice(value: string | number): string | number {",
        "  return value;",
        "}",
        "export const first = 1,",
        "  second: string = String(first);",
        "",
      ].join("\n"),
    );

    const surface = await readPublicSurface(copy);

    expect(surface.get("deep.er.txt")).toBe(
      [
        "first",
        "  export declare const first = 1, second: string;",
        "second",
        "  export declare const first = 1, second: string;",
        "twice",
        "  export declare function twice(value: string): string;",
        "  export declare function twice(value: number): number;",
        "",
      ].join("\n"),
    );
  });

  it("marks a name whose re-export or import carries `type`", async () => {
    const copy = copyPackage();
    // Re-exporting a type-only import without `export type` compiles only
    // when `verbatimModuleSyntax` is off.
    const buildConfig = JSON.parse(
      readFileSync(join(copy, "tsconfig.build.json"), "utf8"),
    );
    buildConfig.compilerOptions.verbatimModuleSyntax = false;
    writeFileSync(
      join(copy, "tsconfig.build.json"),
      JSON.stringify(buildConfig),
    );
    writeFileSync(
      join(copy, "src", "marks.ts"),
      [
        "export type ByExportType = 1;",
        "export type BySpecifier = 2;",
        "export type ByImportType = 3;",
        "export type ByImportSpecifier = 4;",
        "export type Unmarked = 5;",
        "export const unmarkedValue = 6;",
        "",
      ].join("\n"),
    );
    appendFileSync(
      join(copy, "src", "index.ts"),
      [
        "",
        'export type { ByExportType } from "./marks.js";',
        'export { type BySpecifier, unmarkedValue } from "./marks.js";',
        'import type { ByImportType } from "./marks.js";',
        'import { type ByImportSpecifier } from "./marks.js";',
        "export { ByImportType, ByImportSpecifier };",
        'export * from "./more.js";',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(copy, "src", "more.ts"),
      'import type { Unmarked as Local } from "./marks.js";\nexport type Unmarked = Local;\n',
    );

    const names = namesIn((await readPublicSurface(copy)).get("root.txt"));

    expect(names).toEqual(
      expect.arrayContaining([
        "type ByExportType",
        "type BySpecifier",
        "type ByImportType",
        "type ByImportSpecifier",
        "Unmarked",
        "unmarkedValue",
      ]),
    );
  });

  it("lists the types an exported declaration names and no entry exports", async () => {
    const copy = copyPackage();
    writeFileSync(
      join(copy, "src", "hidden.ts"),
      [
        "export interface ByReference { a: 1 }",
        "export interface ByHeritage { b: 2 }",
        "export declare const byTypeof: { c: 3 };",
        "export interface ByImportType { d: 4 }",
        "export interface ByNamespace { e: 5 }",
        "export interface NamedTwice { f: 6 }",
        "export declare class ByImplements { g: 7 }",
        "export enum ByMember { One, Two }",
        "export interface Shown { h: 8 }",
        "",
      ].join("\n"),
    );
    appendFileSync(
      join(copy, "src", "index.ts"),
      [
        "",
        'import type * as hidden from "./hidden.js";',
        'import type { ByHeritage, ByImplements, ByMember, ByReference, NamedTwice, Shown, byTypeof } from "./hidden.js";',
        'export type { Shown } from "./hidden.js";',
        "export type UsesReference<T> = [ByReference, T, Shown, Promise<NamedTwice>];",
        "export interface UsesHeritage extends ByHeritage { twice: NamedTwice }",
        "export type UsesTypeof = typeof byTypeof;",
        'export type UsesImportType = import("./hidden.js").ByImportType;',
        "export type UsesNamespace = hidden.ByNamespace;",
        "export type UsesMember = ByMember.One;",
        'export type UsesAnotherPackage = import("vitest").Mock;',
        "export declare class UsesImplements implements ByImplements { g: 7 }",
        "",
      ].join("\n"),
    );

    const surface = await readPublicSurface(copy);

    const added = (surface.get("unexported-types.txt") ?? "")
      .split("\n")
      .filter((line) => line.includes("(hidden.d.ts)"));
    expect(added).toEqual([
      "ByHeritage (hidden.d.ts) <- .: UsesHeritage",
      "ByImplements (hidden.d.ts) <- .: UsesImplements",
      "ByImportType (hidden.d.ts) <- .: UsesImportType",
      "ByMember (hidden.d.ts) <- .: UsesMember",
      "ByNamespace (hidden.d.ts) <- .: UsesNamespace",
      "ByReference (hidden.d.ts) <- .: UsesReference",
      "NamedTwice (hidden.d.ts) <- .: UsesHeritage, UsesReference",
      "byTypeof (hidden.d.ts) <- .: UsesTypeof",
    ]);
  });

  it("rejects with the compiler's output when the sources do not compile", async () => {
    const copy = copyPackage();
    writeFileSync(
      join(copy, "src", "broken.ts"),
      'export const broken: number = "text";\n',
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      /broken\.ts.*TS2322/s,
    );
  });

  it("rejects, naming the export, when a name comes from another package", async () => {
    const copy = copyPackage();
    appendFileSync(
      join(copy, "src", "index.ts"),
      '\nexport type { Mock as FromOutside } from "vitest";\n',
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      'Entry "." exports "FromOutside" from a module outside this package\'s sources',
    );
  });

  it("rejects, naming the entry, when its types path is not an emitted module", async () => {
    const copy = copyPackage();
    const manifest = JSON.parse(
      readFileSync(join(copy, "package.json"), "utf8"),
    );
    manifest.exports["./ghost"] = { types: "./dist/types/ghost/index.d.ts" };
    writeFileSync(join(copy, "package.json"), JSON.stringify(manifest));

    await expect(readPublicSurface(copy)).rejects.toThrow(
      'Entry "./ghost" has no emitted declaration file',
    );
  });

  it("removes the emitted declarations, whether it returns or rejects", async () => {
    await readPublicSurface(packageDir);
    expect(readdirSync(emitRoot)).toEqual([]);

    const copy = copyPackage();
    writeFileSync(join(copy, "src", "broken.ts"), "export const broken = ;\n");
    await expect(readPublicSurface(copy)).rejects.toThrow();
    expect(readdirSync(emitRoot)).toEqual([]);
  });
});
