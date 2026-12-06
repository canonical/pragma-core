/**
 * A check a distribution declares, through the command line a person runs:
 * it appears under `check` in help, runs from its positional paths with
 * `check`'s exit code, and refuses a path outside the workspace. The bare
 * command line, which declares none, has none.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "../helpers/runCli.js";

let cwd: string;

beforeAll(() => {
  cwd = mkdtempSync(join(tmpdir(), "declared-checks-"));
  mkdirSync(join(cwd, "cards"));
  writeFileSync(join(cwd, "cards", "good.card"), "serves: 2\n");
  writeFileSync(join(cwd, "cards", "bad.card"), "bread\n");
});

afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

describe("a declared check", () => {
  it("is listed in check's help, with its own help page", async () => {
    const parent = await runCli(["check", "--help"], { cwd });
    expect(parent.exitCode).toBe(0);
    expect(parent.stdout).toMatch(/servings/);
    const own = await runCli(["check", "servings", "--help"], { cwd });
    expect(own.exitCode).toBe(0);
    expect(own.stdout).toMatch(/<card\.\.\.>/);
    expect(own.stdout).toMatch(/after writing or editing a recipe card/);
    expect(parent.stdout).toMatch(/recipes check <verb> \[flags\]/);
  });

  it("checks every path it is given and exits 1 on a failure", async () => {
    const passed = await runCli(["check", "servings", "cards/good.card"], {
      cwd,
    });
    expect(passed.exitCode).toBe(0);
    const failed = await runCli(
      ["check", "servings", "cards", "--format", "json"],
      { cwd },
    );
    expect(failed.exitCode).toBe(1);
    expect(JSON.parse(failed.stdout)).toMatchObject({
      ok: true,
      data: {
        passed: false,
        steps: [{ id: "servings", summary: "2 file(s) checked" }],
      },
    });
  });

  it("refuses a path outside the workspace, or missing, as misuse (exit 2)", async () => {
    for (const path of ["../elsewhere.card", "cards/gone.card"]) {
      const result = await runCli(["check", "servings", path], { cwd });
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toMatch(/Invalid card/);
    }
  });
});

describe("the bare command line", () => {
  it("declares no check of its own", async () => {
    const result = await runCli(["check", "--help"], { cwd, mode: "shipped" });
    expect(result.exitCode).toBe(0);
    // A noun with commands beneath it points to their listing; `check` alone
    // points to the root.
    expect(result.stdout).toMatch(/Run `prism --help` to see all commands\./);
    expect(result.stdout).not.toMatch(/check commands/);
  });
});
