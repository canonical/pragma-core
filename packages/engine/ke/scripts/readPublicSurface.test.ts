import {
  appendFileSync,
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
import copyPackage from "./testing/copyPackage.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** Removed after each test, with everything created under it. */
let workDir: string;
/** The directory the reader is given as the system's temporary directory. */
let emitRoot: string;

/** Copies this package to a directory of its own under `workDir`. */
function copyThisPackage(): string {
  const copy = join(workDir, "package");
  copyPackage(packageDir, copy);
  return copy;
}

/** Lists the exported names of an entry file, with their `type ` marks. */
function listNames(text: string | undefined): string[] {
  return (text ?? "").split("\n").filter((line) => /^\S/.test(line));
}

/**
 * Lists the lines of the blocks of `unexported-types.txt` whose first line
 * contains `declaringFile`.
 */
function listBlocks(
  surface: Map<string, string>,
  declaringFile: string,
): string[] {
  return (surface.get("unexported-types.txt") ?? "")
    .split(/\n(?=\S)/)
    .filter((block) => block.includes(declaringFile))
    .flatMap((block) => block.trimEnd().split("\n"));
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
      const names = listNames(surface.get(fileName));
      expect(names.length).toBeGreaterThan(0);
      expect(names).toEqual(
        [...names].sort((a, b) =>
          a.replace(/^type /, "") < b.replace(/^type /, "") ? -1 : 1,
        ),
      );
    }
  });

  it("names a deeper entry with dots and lists each declaration of a name", async () => {
    const copy = copyThisPackage();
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
    const copy = copyThisPackage();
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
        'export type { ByEntryHop } from "./hop.js";',
        'export { ByInnerHop } from "./hop.js";',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(copy, "src", "more.ts"),
      'import type { Unmarked as Local } from "./marks.js";\nexport type Unmarked = Local;\n',
    );
    // Two hops to a class: `type` is written on one hop only, the one next
    // to the entry or the one next to the declaration.
    writeFileSync(
      join(copy, "src", "hop.ts"),
      [
        'export { ByEntryHop } from "./klass.js";',
        'export type { ByInnerHop } from "./klass.js";',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(copy, "src", "klass.ts"),
      "export class ByEntryHop {}\nexport class ByInnerHop {}\n",
    );

    const names = listNames((await readPublicSurface(copy)).get("root.txt"));

    expect(names).toEqual(
      expect.arrayContaining([
        "type ByExportType",
        "type ByEntryHop",
        "type ByInnerHop",
        "type BySpecifier",
        "type ByImportType",
        "type ByImportSpecifier",
        "Unmarked",
        "unmarkedValue",
      ]),
    );
  });

  it("lists what an exported declaration names and no entry exports, with its declarations", async () => {
    const copy = copyThisPackage();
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
        "export declare class ByDottedHeritage { i: 9 }",
        "export declare const byKey: unique symbol;",
        "export declare function byOverload(value: string): string;",
        "export declare function byOverload(value: number): number;",
        "",
      ].join("\n"),
    );
    appendFileSync(
      join(copy, "src", "index.ts"),
      [
        "",
        'import type * as hidden from "./hidden.js";',
        'import type { ByHeritage, ByImplements, ByMember, ByReference, NamedTwice, Shown, byKey, byOverload, byTypeof } from "./hidden.js";',
        'export type { Shown } from "./hidden.js";',
        "export type UsesReference<T> = [ByReference, T, Shown, Promise<NamedTwice>];",
        "export interface UsesHeritage extends ByHeritage { twice: NamedTwice }",
        "export type UsesTypeof = typeof byTypeof;",
        'export type UsesImportType = import("./hidden.js").ByImportType;',
        "export type UsesNamespace = hidden.ByNamespace;",
        "export type UsesMember = ByMember.One;",
        'export type UsesAnotherPackage = import("vitest").Mock;',
        "export declare class UsesImplements implements ByImplements { g: 7 }",
        "export declare class UsesDottedHeritage extends hidden.ByDottedHeritage {}",
        "export interface UsesKeys { [byKey]: true; [Symbol.iterator]: true; [-1]: true }",
        "export type UsesOverload = typeof byOverload;",
        "",
      ].join("\n"),
    );

    const surface = await readPublicSurface(copy);

    expect(listBlocks(surface, "(hidden.d.ts)")).toEqual([
      "ByDottedHeritage (hidden.d.ts) <- .: UsesDottedHeritage",
      "  export declare class ByDottedHeritage {",
      "      i: 9;",
      "  }",
      "ByHeritage (hidden.d.ts) <- .: UsesHeritage",
      "  export interface ByHeritage {",
      "      b: 2;",
      "  }",
      "ByImplements (hidden.d.ts) <- .: UsesImplements",
      "  export declare class ByImplements {",
      "      g: 7;",
      "  }",
      "ByImportType (hidden.d.ts) <- .: UsesImportType",
      "  export interface ByImportType {",
      "      d: 4;",
      "  }",
      "ByMember (hidden.d.ts) <- .: UsesMember",
      "  export declare enum ByMember {",
      "      One = 0,",
      "      Two = 1",
      "  }",
      "ByNamespace (hidden.d.ts) <- .: UsesNamespace",
      "  export interface ByNamespace {",
      "      e: 5;",
      "  }",
      "ByReference (hidden.d.ts) <- .: UsesReference",
      "  export interface ByReference {",
      "      a: 1;",
      "  }",
      "NamedTwice (hidden.d.ts) <- .: UsesHeritage, UsesReference",
      "  export interface NamedTwice {",
      "      f: 6;",
      "  }",
      "byKey (hidden.d.ts) <- .: UsesKeys",
      "  export declare const byKey: unique symbol;",
      "byOverload (hidden.d.ts) <- .: UsesOverload",
      "  export declare function byOverload(value: string): string;",
      "  export declare function byOverload(value: number): number;",
      "byTypeof (hidden.d.ts) <- .: UsesTypeof",
      "  export declare const byTypeof: {",
      "      c: 3;",
      "  };",
    ]);
  });

  it("lists what is reached only through an unexported type, once, for each entry that reaches it", async () => {
    const copy = copyThisPackage();
    writeFileSync(
      join(copy, "src", "chain.ts"),
      [
        "export interface Outer { inner: Inner; again: Inner }",
        "export interface Inner { self: Inner; outer: Outer; leaf: Leaf }",
        "export interface Leaf { a: 1 }",
        "",
      ].join("\n"),
    );
    appendFileSync(
      join(copy, "src", "index.ts"),
      [
        "",
        'import type { Leaf, Outer } from "./chain.js";',
        "export declare function usesOuter(): Outer;",
        "export declare function usesLeaf(): Leaf;",
        "",
      ].join("\n"),
    );
    appendFileSync(
      join(copy, "src", "http", "index.ts"),
      '\nexport declare function usesInner(): import("../chain.js").Inner;\n',
    );

    const surface = await readPublicSurface(copy);

    const headers = listBlocks(surface, "(chain.d.ts)").filter((line) =>
      /^\S/.test(line),
    );
    expect(headers).toEqual([
      "Inner (chain.d.ts) <- .: usesOuter; ./http: usesInner",
      "Leaf (chain.d.ts) <- .: usesLeaf, usesOuter; ./http: usesInner",
      "Outer (chain.d.ts) <- .: usesOuter; ./http: usesInner",
    ]);
  });

  it("lists the exports of a module exported as a namespace under the namespace's name", async () => {
    const copy = copyThisPackage();
    writeFileSync(
      join(copy, "src", "spaced.ts"),
      [
        "export interface Inner { a: 1 }",
        "export declare function make(): Inner;",
        'export * as deeper from "./deepest.js";',
        "",
      ].join("\n"),
    );
    writeFileSync(
      join(copy, "src", "deepest.ts"),
      "export declare const leaf: 1;\n",
    );
    appendFileSync(
      join(copy, "src", "index.ts"),
      [
        "",
        'export * as ns from "./spaced.js";',
        'export type * as typed from "./deepest.js";',
        'import type { Inner } from "./spaced.js";',
        "export declare function usesInner(): Inner;",
        "",
      ].join("\n"),
    );

    const surface = await readPublicSurface(copy);

    const root = (surface.get("root.txt") ?? "").split("\n");
    expect(
      root.slice(root.indexOf("ns.Inner"), root.indexOf("ns.make") + 2),
    ).toEqual([
      "ns.Inner",
      "  export interface Inner {",
      "      a: 1;",
      "  }",
      "ns.deeper.leaf",
      "  export declare const leaf: 1;",
      "ns.make",
      "  export declare function make(): Inner;",
    ]);
    expect(listNames(surface.get("root.txt"))).toEqual(
      expect.arrayContaining(["type typed.leaf", "usesInner"]),
    );
    expect(listNames(surface.get("root.txt"))).not.toContain("ns");
    expect(surface.get("unexported-types.txt")).not.toContain("Inner");
  });

  it("rejects with the compiler's output when the sources do not compile", async () => {
    const copy = copyThisPackage();
    writeFileSync(
      join(copy, "src", "broken.ts"),
      'export const broken: number = "text";\n',
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      /broken\.ts.*TS2322/s,
    );
  });

  it("emits with the compiler installed for the package it reads", async () => {
    const copy = copyThisPackage();
    const installed = join(packageDir, "node_modules");
    rmSync(join(copy, "node_modules"));
    mkdirSync(join(copy, "node_modules", "typescript", "bin"), {
      recursive: true,
    });
    for (const name of readdirSync(installed)) {
      if (name === "typescript") continue;
      symlinkSync(join(installed, name), join(copy, "node_modules", name));
    }
    writeFileSync(
      join(copy, "node_modules", "typescript", "package.json"),
      "{}",
    );
    writeFileSync(
      join(copy, "node_modules", "typescript", "bin", "tsc"),
      'console.log("the compiler of the copy");\nprocess.exit(1);\n',
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      "the compiler of the copy",
    );
  });

  it("rejects, naming the export, when a name comes from another package", async () => {
    const copy = copyThisPackage();
    appendFileSync(
      join(copy, "src", "index.ts"),
      '\nexport type { Mock as FromOutside } from "vitest";\n',
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      'Entry "." exports "FromOutside" from a module outside this package\'s sources',
    );
  });

  it("rejects, naming the entry, when its types path is not an emitted module", async () => {
    const copy = copyThisPackage();
    const manifest = JSON.parse(
      readFileSync(join(copy, "package.json"), "utf8"),
    );
    manifest.exports["./ghost"] = { types: "./dist/types/ghost/index.d.ts" };
    writeFileSync(join(copy, "package.json"), JSON.stringify(manifest));

    await expect(readPublicSurface(copy)).rejects.toThrow(
      'Entry "./ghost" has no emitted declaration file',
    );
  });

  it("rejects, naming the package, when its manifest has no exports map", async () => {
    const copy = copyThisPackage();
    writeFileSync(join(copy, "package.json"), JSON.stringify({ name: "bare" }));

    await expect(readPublicSurface(copy)).rejects.toThrow(
      `package.json of ${copy} has no "exports" map.`,
    );
  });

  it("rejects, naming the entry, when it has no types path", async () => {
    const copy = copyThisPackage();
    const manifest = JSON.parse(
      readFileSync(join(copy, "package.json"), "utf8"),
    );
    manifest.exports["./untyped"] = { import: "./dist/esm/untyped.js" };
    writeFileSync(join(copy, "package.json"), JSON.stringify(manifest));

    await expect(readPublicSurface(copy)).rejects.toThrow(
      `Entry "./untyped" of the exports map of ${copy} has no "types" path.`,
    );
  });

  it("rejects, naming the package, when the build configuration sets no declarationDir", async () => {
    const copy = copyThisPackage();
    const buildConfig = JSON.parse(
      readFileSync(join(copy, "tsconfig.build.json"), "utf8"),
    );
    delete buildConfig.compilerOptions.declarationDir;
    writeFileSync(
      join(copy, "tsconfig.build.json"),
      JSON.stringify(buildConfig),
    );

    await expect(readPublicSurface(copy)).rejects.toThrow(
      `tsconfig.build.json of ${copy} sets no "declarationDir".`,
    );
  });

  it("removes the emitted declarations, whether it returns or rejects", async () => {
    await readPublicSurface(packageDir);
    expect(readdirSync(emitRoot)).toEqual([]);

    const copy = copyThisPackage();
    writeFileSync(join(copy, "src", "broken.ts"), "export const broken = ;\n");
    await expect(readPublicSurface(copy)).rejects.toThrow();
    expect(readdirSync(emitRoot)).toEqual([]);
  });
});
