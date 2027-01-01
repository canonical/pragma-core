import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { API } from "typescript/unstable/async";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import listExports from "./listExports.js";
import openDeclarations from "./testing/openDeclarations.js";

let dir: string;
let api: API | undefined;

/**
 * Lists the exports of `index.d.ts` among `files`, sorted by name, each as its
 * name, prefixed with `type ` when it is marked type-only, and the text of its
 * declarations.
 */
async function list(files: Record<string, string>): Promise<string[][]> {
  const opened = await openDeclarations(dir, files, ["index.d.ts"]);
  api = opened.api;
  const [{ project, symbol }] = [...opened.modules.values()];
  const names = await listExports(project.checker, symbol, ".");
  names.sort((a, b) => (a.name < b.name ? -1 : 1));
  return names.map(({ name, isTypeOnly, declarations }) => [
    isTypeOnly ? `type ${name}` : name,
    ...declarations.map((node) => node.getText(node.getSourceFile())),
  ]);
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "list-exports-")));
});

afterEach(async () => {
  await api?.close();
  api = undefined;
  rmSync(dir, { recursive: true });
});

describe("listExports", () => {
  it("lists each exported name with the declarations it stands for, through re-exports", async () => {
    const names = await list({
      "index.d.ts": [
        "export declare function twice(value: string): string;",
        "export declare function twice(value: number): number;",
        'export { inner as renamed } from "./hop.js";',
        'export * from "./star.js";',
        "",
      ].join("\n"),
      "hop.d.ts": 'export { inner } from "./inner.js";\n',
      "inner.d.ts": "export declare const inner: 1;\n",
      "star.d.ts": "export interface Starred { a: 1 }\n",
    });

    expect(names).toEqual([
      ["Starred", "export interface Starred { a: 1 }"],
      ["renamed", "export declare const inner: 1;"],
      [
        "twice",
        "export declare function twice(value: string): string;",
        "export declare function twice(value: number): number;",
      ],
    ]);
  });

  it("marks a name type-only when a re-export or import on the way carries `type`", async () => {
    const names = await list({
      "index.d.ts": [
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
      "marks.d.ts": [
        "export type ByExportType = 1;",
        "export type BySpecifier = 2;",
        "export type ByImportType = 3;",
        "export type ByImportSpecifier = 4;",
        "export type Unmarked = 5;",
        "export declare const unmarkedValue = 6;",
        "",
      ].join("\n"),
      "more.d.ts":
        'import type { Unmarked as Local } from "./marks.js";\nexport type Unmarked = Local;\n',
      // Two hops to a class: `type` is written on one hop only, the one next
      // to the entry or the one next to the declaration.
      "hop.d.ts": [
        'export { ByEntryHop } from "./klass.js";',
        'export type { ByInnerHop } from "./klass.js";',
        "",
      ].join("\n"),
      "klass.d.ts":
        "export declare class ByEntryHop {}\nexport declare class ByInnerHop {}\n",
    });

    expect(names.map(([name]) => name).sort()).toEqual([
      "Unmarked",
      "type ByEntryHop",
      "type ByExportType",
      "type ByImportSpecifier",
      "type ByImportType",
      "type ByInnerHop",
      "type BySpecifier",
      "unmarkedValue",
    ]);
  });

  it("lists a module exported as a namespace by its exports, marked when the namespace or the member is", async () => {
    const names = await list({
      "index.d.ts": [
        'export * as ns from "./spaced.js";',
        'export type * as typed from "./deepest.js";',
        "",
      ].join("\n"),
      "spaced.d.ts": [
        "export interface Inner { a: 1 }",
        'export * as deeper from "./deepest.js";',
        'export type { MarkedMember } from "./klass.js";',
        "",
      ].join("\n"),
      "deepest.d.ts": "export declare const leaf: 1;\n",
      "klass.d.ts": "export declare class MarkedMember {}\n",
    });

    expect(names).toEqual([
      ["ns.Inner", "export interface Inner { a: 1 }"],
      ["type ns.MarkedMember", "export declare class MarkedMember {}"],
      ["ns.deeper.leaf", "export declare const leaf: 1;"],
      ["type typed.leaf", "export declare const leaf: 1;"],
    ]);
  });

  it("rejects, naming the export, when a name comes from a module that does not resolve", async () => {
    await expect(
      list({
        "index.d.ts": 'export type { Mock as FromOutside } from "vitest";\n',
      }),
    ).rejects.toThrow(
      'Entry "." exports "FromOutside" from a module outside this package\'s sources: its signature cannot be listed.',
    );
  });

  it("rejects, naming the module, when every name of a module that does not resolve is exported", async () => {
    await expect(
      list({ "index.d.ts": 'export * from "graphql";\n' }),
    ).rejects.toThrow(
      'Entry "." exports every name of "graphql", a module outside this package\'s sources: their signatures cannot be listed.',
    );
  });

  it("rejects such a module behind modules that are re-exported whole, and under a namespace", async () => {
    const behind = {
      // Each module re-exports the other whole: every file is read once.
      "one.d.ts": 'export * from "./two.js";\nexport declare const one: 1;\n',
      "two.d.ts": 'export * from "./one.js";\nexport * from "graphql";\n',
    };

    await expect(
      list({ ...behind, "index.d.ts": 'export * from "./one.js";\n' }),
    ).rejects.toThrow('exports every name of "graphql"');
    await api?.close();
    await expect(
      list({ ...behind, "index.d.ts": 'export * as ns from "./one.js";\n' }),
    ).rejects.toThrow('exports every name of "graphql"');
  });

  it("lists every name of a module that a declaration file of the package declares", async () => {
    const names = await list({
      "index.d.ts":
        '/// <reference path="./ambient.d.ts" />\nexport * from "ambient";\n',
      "ambient.d.ts":
        'declare module "ambient" {\n  export const declared: 1;\n}\n',
    });

    expect(names).toEqual([["declared", "export const declared: 1;"]]);
  });
});
