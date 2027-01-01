import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { API } from "typescript/unstable/async";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import resolveDeclarations from "./resolveDeclarations.js";
import openDeclarations from "./testing/openDeclarations.js";

let dir: string;
let api: API | undefined;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "resolve-declarations-")));
});

afterEach(async () => {
  await api?.close();
  api = undefined;
  rmSync(dir, { recursive: true });
});

describe("resolveDeclarations", () => {
  it("returns one node per declaration, and the whole statement for a variable", async () => {
    const opened = await openDeclarations(
      dir,
      {
        "index.d.ts": [
          "export declare function twice(value: string): string;",
          "export declare function twice(value: number): number;",
          "export declare const first = 1, second: string;",
          "export interface Shape { a: 1 }",
          "",
        ].join("\n"),
      },
      ["index.d.ts"],
    );
    api = opened.api;
    const [{ project, symbol }] = [...opened.modules.values()];

    const texts = new Map<string, string[]>();
    for (const exported of await project.checker.getExportsOfModule(symbol)) {
      texts.set(
        exported.name,
        (await resolveDeclarations(exported)).map((node) =>
          node.getText(node.getSourceFile()),
        ),
      );
    }

    expect(Object.fromEntries(texts)).toEqual({
      twice: [
        "export declare function twice(value: string): string;",
        "export declare function twice(value: number): number;",
      ],
      first: ["export declare const first = 1, second: string;"],
      second: ["export declare const first = 1, second: string;"],
      Shape: ["export interface Shape { a: 1 }"],
    });
  });
});
