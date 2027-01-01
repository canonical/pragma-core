import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { API } from "typescript/unstable/async";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import listAugmentations from "./listAugmentations.js";
import openDeclarations from "./testing/openDeclarations.js";

let dir: string;
let api: API | undefined;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "list-augmentations-")));
});

afterEach(async () => {
  await api?.close();
  api = undefined;
  rmSync(dir, { recursive: true });
});

describe("listAugmentations", () => {
  it("lists the `declare module` and `declare global` blocks of the files an entry loads, by file", async () => {
    const opened = await openDeclarations(
      dir,
      {
        "index.d.ts": [
          'export { late } from "./z/late.js";',
          'import "./early.js";',
          "export declare namespace Local { const inside: 1; }",
          "",
        ].join("\n"),
        "z/late.d.ts": [
          "declare global { interface Window { late: 1 } }",
          "export declare const late: 1;",
          "",
        ].join("\n"),
        "early.d.ts": [
          'declare module "vitest" { interface Assertion { early(): void } }',
          "declare global { interface Window { early: 1 } }",
          "export {};",
          "",
        ].join("\n"),
        "unloaded.d.ts":
          'declare module "vitest" { interface Assertion { unloaded(): void } }\nexport {};\n',
      },
      ["index.d.ts"],
    );
    api = opened.api;
    const [{ project }] = [...opened.modules.values()];

    const augmentations = await listAugmentations(project.program, dir);

    expect(
      augmentations.map(({ label, declaration }) => [
        label,
        declaration.getText(declaration.getSourceFile()),
      ]),
    ).toEqual([
      [
        'declare module "vitest" (early.d.ts)',
        'declare module "vitest" { interface Assertion { early(): void } }',
      ],
      [
        "declare global (early.d.ts)",
        "declare global { interface Window { early: 1 } }",
      ],
      [
        "declare global (z/late.d.ts)",
        "declare global { interface Window { late: 1 } }",
      ],
    ]);
  });
});
