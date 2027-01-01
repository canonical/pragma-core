import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { API } from "typescript/unstable/async";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import openDeclarations from "./openDeclarations.js";

let dir: string;
let api: API | undefined;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "open-declarations-")));
});

afterEach(async () => {
  await api?.close();
  api = undefined;
  rmSync(dir, { recursive: true });
});

describe("openDeclarations", () => {
  it("writes every file, creating directories, and returns the module of each opened one", async () => {
    const opened = await openDeclarations(
      dir,
      {
        "index.d.ts": 'export { inner } from "./deep/er/inner.js";\n',
        "deep/er/inner.d.ts": "export declare const inner: 1;\n",
        "other.d.ts": "export declare const other: 2;\n",
      },
      ["index.d.ts", "other.d.ts"],
    );
    api = opened.api;

    expect(readFileSync(join(dir, "deep", "er", "inner.d.ts"), "utf8")).toBe(
      "export declare const inner: 1;\n",
    );
    expect([...opened.modules.keys()]).toEqual(["index.d.ts", "other.d.ts"]);
    const names: string[][] = [];
    for (const { project, symbol } of opened.modules.values()) {
      const exported = await project.checker.getExportsOfModule(symbol);
      names.push(exported.map(({ name }) => name));
    }
    expect(names).toEqual([["inner"], ["other"]]);
  });
});
