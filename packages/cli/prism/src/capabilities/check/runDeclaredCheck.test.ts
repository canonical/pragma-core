import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import runDeclaredCheck from "./runDeclaredCheck.js";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A temporary folder, removed after the test. */
function temp(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `declared-check-${name}-`));
  temps.push(dir);
  return dir;
}

/** A workspace holding the given cards, with its runtime. */
function workspace(cards: Readonly<Record<string, string>>) {
  const cwd = temp("workspace");
  for (const [path, text] of Object.entries(cards)) {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  return bootRuntime(TEST_FLAGS, cwd);
}

describe("runDeclaredCheck", () => {
  it("reports the checker's findings as one step named after the check", async () => {
    const runtime = workspace({
      "cards/pancakes.card": "serves: 4\n",
      "cards/toast.card": "bread\n",
      "cards/air.card": "title\nserves: 0\n",
    });
    expect(
      await runDeclaredCheck(
        servingsCheck,
        ["cards/pancakes.card", "cards/toast.card", "cards/air.card"],
        runtime,
      ),
    ).toEqual({
      passed: false,
      failures: 1,
      warnings: 1,
      steps: [
        {
          id: "servings",
          status: "fail",
          summary: "3 file(s) checked",
          findings: [
            {
              severity: "failure",
              message: "states no servings",
              rule: "card.servings",
              file: "cards/toast.card",
            },
            {
              severity: "warning",
              message: "serves nobody",
              rule: "card.nobody",
              file: "cards/air.card",
              line: 2,
              column: 9,
            },
          ],
        },
      ],
    });
  });

  it("passes on warnings alone, and takes one path as a bare value", async () => {
    const runtime = workspace({ "air.card": "serves: 0\n" });
    expect(
      await runDeclaredCheck(servingsCheck, "air.card", runtime),
    ).toMatchObject({
      passed: true,
      steps: [{ status: "pass", summary: "1 file(s) checked" }],
    });
  });

  it("keeps only the fields check knows from a finding", async () => {
    const runtime = workspace({});
    const declaration: CheckDeclaration = {
      ...servingsCheck,
      load: async () => async () => ({
        files: ["a"],
        findings: [
          {
            severity: "failure",
            message: "bad",
            source: "the whole file",
          } as never,
        ],
      }),
    };
    const data = await runDeclaredCheck(declaration, ["a"], runtime);
    expect(data.steps.at(0)?.findings).toEqual([
      { severity: "failure", message: "bad" },
    ]);
  });

  it("refuses a path that leaves the workspace before loading the checker", async () => {
    const runtime = workspace({});
    const outside = temp("outside");
    writeFileSync(join(outside, "secret.card"), "serves: 1\n");
    symlinkSync(join(outside, "secret.card"), join(runtime.cwd, "link.card"));
    const load = vi.fn(servingsCheck.load);
    const declaration = { ...servingsCheck, load };
    for (const path of [
      join(outside, "secret.card"),
      "../secret.card",
      "link.card",
    ]) {
      await expect(
        runDeclaredCheck(declaration, [path], runtime),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
    expect(load).not.toHaveBeenCalled();
  });

  it("refuses a call naming no path", async () => {
    const runtime = workspace({});
    await expect(
      runDeclaredCheck(servingsCheck, [], runtime),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "check servings needs at least one card.",
    });
    await expect(
      runDeclaredCheck(servingsCheck, undefined, runtime),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
