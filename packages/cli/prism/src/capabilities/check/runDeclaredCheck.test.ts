import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { CHECK_BOUNDS } from "./constants.js";
import runDeclaredCheck from "./runDeclaredCheck.js";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A workspace holding the given cards, with its runtime. */
function workspace(cards: Readonly<Record<string, string>>) {
  const cwd = mkdtempSync(join(tmpdir(), "declared-check-"));
  temps.push(cwd);
  for (const [path, text] of Object.entries(cards)) {
    mkdirSync(join(cwd, path, ".."), { recursive: true });
    writeFileSync(join(cwd, path), text);
  }
  return bootRuntime(TEST_FLAGS, cwd);
}

/** The servings check with its checker replaced. */
const withChecker = (
  checker: Awaited<ReturnType<CheckDeclaration["load"]>>,
  extra: Partial<CheckDeclaration> = {},
): CheckDeclaration => ({
  ...servingsCheck,
  ...extra,
  load: async () => checker,
});

describe("runDeclaredCheck", () => {
  it("reports the checker's findings for every file under a folder, as one step", async () => {
    const runtime = workspace({
      "cards/pancakes.card": "serves: 4\n",
      "cards/toast.card": "bread\n",
      "cards/sub/air.card": "title\nserves: 0\n",
      "cards/notes.txt": "not read",
    });
    expect(await runDeclaredCheck(servingsCheck, ["cards"], runtime)).toEqual({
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
              severity: "warning",
              message: "serves nobody",
              rule: "card.nobody",
              file: "cards/sub/air.card",
              line: 2,
              column: 9,
            },
            {
              severity: "failure",
              message: "states no servings",
              rule: "card.servings",
              file: "cards/toast.card",
            },
          ],
        },
      ],
    });
  });

  it("passes on warnings alone", async () => {
    const runtime = workspace({ "air.card": "serves: 0\n" });
    expect(
      await runDeclaredCheck(servingsCheck, "air.card", runtime),
    ).toMatchObject({ passed: true, steps: [{ status: "pass" }] });
  });

  it("hands the checker text, never a path to read", async () => {
    const runtime = workspace({ "a.card": "serves: 1\n" });
    const checker = vi.fn(() => []);
    await runDeclaredCheck(withChecker(checker), ["a.card"], runtime);
    expect(checker).toHaveBeenCalledWith({
      file: "a.card",
      text: "serves: 1\n",
    });
  });

  it("passes over a pipe in a folder without hanging, and checks the rest", async () => {
    // Only regular files are gathered; a pipe swapped in after gathering is
    // refused on its open descriptor (readCheckFile.test.ts).
    const runtime = workspace({ "cards/a.card": "serves: 1\n" });
    execFileSync("mkfifo", [join(runtime.cwd, "cards", "pipe.card")]);
    const data = await runDeclaredCheck(servingsCheck, ["cards"], runtime);
    expect(data.steps.at(0)).toMatchObject({
      summary: "1 file(s) checked",
      findings: [],
    });
  });

  it("answers a failure at its deadline instead of hanging", async () => {
    const runtime = workspace({ "a.card": "" });
    const never = withChecker(() => new Promise(() => {}), { deadline: 20 });
    expect(await runDeclaredCheck(never, ["a.card"], runtime)).toMatchObject({
      passed: false,
      steps: [
        {
          findings: [
            {
              severity: "failure",
              rule: "check.deadline",
              message: "did not finish within 20 ms",
            },
          ],
        },
      ],
    });
  });

  it("lists findings up to the bound, counting the rest", async () => {
    const runtime = workspace({ "a.card": "" });
    const many = withChecker(() =>
      Array.from({ length: 5 }, (_, i) => ({
        severity: "failure" as const,
        message: `m${i}`,
      })),
    );
    const data = await runDeclaredCheck(many, ["a.card"], runtime, {
      ...CHECK_BOUNDS,
      findings: 2,
    });
    expect(data.failures).toBe(5);
    expect(data.steps.at(0)?.findings).toHaveLength(2);
    expect(data.steps.at(0)?.omitted).toBe(3);
  });

  it("stops reading at the bound on bytes", async () => {
    const runtime = workspace({
      "a.card": "serves: 1\n",
      "b.card": "serves: 1\n",
    });
    const data = await runDeclaredCheck(servingsCheck, ["."], runtime, {
      ...CHECK_BOUNDS,
      totalBytes: 15,
    });
    expect(data.steps.at(0)).toMatchObject({
      summary: "1 file(s) checked",
      findings: [
        {
          rule: "path.limit",
          message: "stopped after 15 bytes read; name fewer paths",
        },
      ],
    });
  });

  it("reports a file over the size bound and does not hand it to the checker", async () => {
    const runtime = workspace({ "big.card": "x".repeat(50) });
    const checker = vi.fn(() => []);
    const data = await runDeclaredCheck(
      withChecker(checker),
      ["big.card"],
      runtime,
      {
        ...CHECK_BOUNDS,
        fileBytes: 10,
      },
    );
    expect(checker).not.toHaveBeenCalled();
    expect(data.steps.at(0)?.findings).toEqual([
      {
        severity: "failure",
        rule: "path.too-large",
        message: "is larger than 10 bytes, and was not read",
        file: "big.card",
      },
    ]);
  });

  it("fails on malformed checker output rather than passing", async () => {
    const runtime = workspace({ "a.card": "" });
    const data = await runDeclaredCheck(
      withChecker(() => [{ severity: "info", message: "?" }] as never),
      ["a.card"],
      runtime,
    );
    expect(data).toMatchObject({
      passed: false,
      steps: [{ findings: [{ rule: "check.malformed" }] }],
    });
  });

  it("names a folder it did not enter relative to the workspace", async () => {
    const runtime = workspace({ "a/b/c.card": "serves: 1\n" });
    const data = await runDeclaredCheck(servingsCheck, ["a"], runtime, {
      ...CHECK_BOUNDS,
      depth: 0,
    });
    expect(data.steps.at(0)?.findings).toEqual([
      {
        severity: "failure",
        message: "is deeper than 0 folders, and was not read",
        rule: "path.too-deep",
        file: "a/b",
      },
    ]);
  });

  it("stops between files once its deadline has passed", async () => {
    const runtime = workspace({ "a.card": "", "b.card": "" });
    const checker = vi.fn(
      () => new Promise<[]>((resolve) => setTimeout(() => resolve([]), 40)),
    );
    const data = await runDeclaredCheck(
      withChecker(checker, { deadline: 10 }),
      ["."],
      runtime,
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(checker).toHaveBeenCalledTimes(1);
    expect(data.steps.at(0)?.findings.at(-1)?.rule).toBe("check.deadline");
  });

  it("refuses a path outside the workspace before loading the checker", async () => {
    const runtime = workspace({});
    const load = vi.fn(servingsCheck.load);
    await expect(
      runDeclaredCheck({ ...servingsCheck, load }, ["../x.card"], runtime),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(load).not.toHaveBeenCalled();
  });
});
