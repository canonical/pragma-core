import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { API } from "typescript/unstable/async";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import listExports from "./listExports.js";
import listUnexportedTypes from "./listUnexportedTypes.js";
import openDeclarations from "./testing/openDeclarations.js";
import type { ListedEntry } from "./types.js";

let dir: string;
let api: API | undefined;

/**
 * Lists the unexported types of the package whose declaration files are
 * `files` and whose entries are `entries`, entry key to path. Each type is
 * returned as its label followed by `<- <entry>: <names>` for each entry that
 * reaches it, and the text of its declarations; the types are sorted by label.
 */
async function list(
  files: Record<string, string>,
  entries: Record<string, string>,
): Promise<string[][]> {
  const opened = await openDeclarations(dir, files, Object.values(entries));
  api = opened.api;
  const listed: ListedEntry[] = [];
  for (const [key, path] of Object.entries(entries)) {
    const module = opened.modules.get(path);
    if (!module) throw new Error(`${path} was not opened.`);
    const { project, symbol } = module;
    listed.push({
      key,
      checker: project.checker,
      names: await listExports(project.checker, symbol, key),
    });
  }
  const types = await listUnexportedTypes(listed, dir);
  return types
    .map(({ label, declarations, reachedBy }) => [
      label,
      ...[...reachedBy].map(
        ([key, names]) => `<- ${key}: ${[...names].sort().join(", ")}`,
      ),
      ...declarations.map((node) => node.getText(node.getSourceFile())),
    ])
    .sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "list-unexported-types-")));
});

afterEach(async () => {
  await api?.close();
  api = undefined;
  rmSync(dir, { recursive: true });
});

describe("listUnexportedTypes", () => {
  it("lists what an exported declaration names and no entry exports, with its declarations", async () => {
    const types = await list(
      {
        "hidden.d.ts": [
          "export interface ByReference { a: 1 }",
          "export interface ByHeritage { b: 2 }",
          "export declare const byTypeof: { c: 3 };",
          "export interface ByImportType { d: 4 }",
          "export interface ByNamespace { e: 5 }",
          "export interface NamedTwice { f: 6 }",
          "export declare class ByImplements { g: 7 }",
          "export declare enum ByMember { One = 0, Two = 1 }",
          "export interface Shown { h: 8 }",
          "export declare class ByDottedHeritage { i: 9 }",
          "export declare const byKey: unique symbol;",
          "export declare function byOverload(value: string): string;",
          "export declare function byOverload(value: number): number;",
          "",
        ].join("\n"),
        "index.d.ts": [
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
      },
      { ".": "index.d.ts" },
    );

    expect(types).toEqual([
      [
        "ByDottedHeritage (hidden.d.ts)",
        "<- .: UsesDottedHeritage",
        "export declare class ByDottedHeritage { i: 9 }",
      ],
      [
        "ByHeritage (hidden.d.ts)",
        "<- .: UsesHeritage",
        "export interface ByHeritage { b: 2 }",
      ],
      [
        "ByImplements (hidden.d.ts)",
        "<- .: UsesImplements",
        "export declare class ByImplements { g: 7 }",
      ],
      [
        "ByImportType (hidden.d.ts)",
        "<- .: UsesImportType",
        "export interface ByImportType { d: 4 }",
      ],
      [
        "ByMember (hidden.d.ts)",
        "<- .: UsesMember",
        "export declare enum ByMember { One = 0, Two = 1 }",
      ],
      [
        "ByNamespace (hidden.d.ts)",
        "<- .: UsesNamespace",
        "export interface ByNamespace { e: 5 }",
      ],
      [
        "ByReference (hidden.d.ts)",
        "<- .: UsesReference",
        "export interface ByReference { a: 1 }",
      ],
      [
        "NamedTwice (hidden.d.ts)",
        "<- .: UsesHeritage, UsesReference",
        "export interface NamedTwice { f: 6 }",
      ],
      [
        "byKey (hidden.d.ts)",
        "<- .: UsesKeys",
        "export declare const byKey: unique symbol;",
      ],
      [
        "byOverload (hidden.d.ts)",
        "<- .: UsesOverload",
        "export declare function byOverload(value: string): string;",
        "export declare function byOverload(value: number): number;",
      ],
      [
        "byTypeof (hidden.d.ts)",
        "<- .: UsesTypeof",
        "export declare const byTypeof: { c: 3 };",
      ],
    ]);
  });

  it("lists what is reached only through an unexported type, once, for each entry that reaches it", async () => {
    const types = await list(
      {
        "chain.d.ts": [
          "export interface Outer { inner: Inner; again: Inner }",
          "export interface Inner { self: Inner; outer: Outer; leaf: Leaf }",
          "export interface Leaf { a: 1 }",
          "",
        ].join("\n"),
        "index.d.ts": [
          'import type { Leaf, Outer } from "./chain.js";',
          "export declare function usesOuter(): Outer;",
          "export declare function usesLeaf(): Leaf;",
          "",
        ].join("\n"),
        "http/index.d.ts":
          'export declare function usesInner(): import("../chain.js").Inner;\n',
      },
      { ".": "index.d.ts", "./http": "http/index.d.ts" },
    );

    expect(types.map((type) => type.slice(0, 3))).toEqual([
      ["Inner (chain.d.ts)", "<- .: usesOuter", "<- ./http: usesInner"],
      [
        "Leaf (chain.d.ts)",
        "<- .: usesLeaf, usesOuter",
        "<- ./http: usesInner",
      ],
      ["Outer (chain.d.ts)", "<- .: usesOuter", "<- ./http: usesInner"],
    ]);
  });

  it("lists nothing for a name that an entry exports under a namespace", async () => {
    const types = await list(
      {
        "spaced.d.ts": "export interface Inner { a: 1 }\n",
        "index.d.ts": [
          'export * as ns from "./spaced.js";',
          'import type { Inner } from "./spaced.js";',
          "export declare function usesInner(): Inner;",
          "",
        ].join("\n"),
      },
      { ".": "index.d.ts" },
    );

    expect(types).toEqual([]);
  });

  it("lists every export of a module that an `import` type names whole", async () => {
    const types = await list(
      {
        "whole.d.ts": [
          "export interface ByWholeModule { a: 1 }",
          "export declare const byWholeModule: 2;",
          'export type { Shown } from "./shown.js";',
          "",
        ].join("\n"),
        "shown.d.ts": "export interface Shown { b: 3 }\n",
        "index.d.ts": [
          'export type { Shown } from "./shown.js";',
          'export type UsesWholeModule = typeof import("./whole.js");',
          'export type UsesAnotherPackage = typeof import("vitest");',
          "",
        ].join("\n"),
      },
      { ".": "index.d.ts" },
    );

    expect(types).toEqual([
      [
        "ByWholeModule (whole.d.ts)",
        "<- .: UsesWholeModule",
        "export interface ByWholeModule { a: 1 }",
      ],
      [
        "byWholeModule (whole.d.ts)",
        "<- .: UsesWholeModule",
        "export declare const byWholeModule: 2;",
      ],
    ]);
  });
});
