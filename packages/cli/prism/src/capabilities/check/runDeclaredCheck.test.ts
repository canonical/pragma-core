import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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

/** The servings check with its checker named `exported`. */
const withChecker = (
  exported: string,
  extra: Partial<CheckDeclaration> = {},
): CheckDeclaration => ({
  ...servingsCheck,
  ...extra,
  checker: { ...servingsCheck.checker, export: exported },
});

describe("runDeclaredCheck", () => {
  it("reports the checker's findings for every file under a folder, spelled as named", async () => {
    const runtime = workspace({
      "cards/pancakes.card": "serves: 4\n",
      "cards/toast.card": "bread\n",
      "cards/sub/air.card": "title\nserves: 0\n",
      "cards/notes.txt": "not read",
    });
    expect(
      await runDeclaredCheck(servingsCheck, ["./cards/"], runtime),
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

  it("stops a checker that never yields at its deadline, fails, and the next run answers at once", async () => {
    const runtime = workspace({ "a.card": "serves: 1\n" });
    const started = performance.now();
    const spun = await runDeclaredCheck(
      withChecker("spinForever", { deadline: 300 }),
      ["a.card"],
      runtime,
    );
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(spun).toMatchObject({
      passed: false,
      steps: [
        {
          findings: [
            {
              rule: "check.deadline",
              message: "did not finish within 300 ms, and was stopped",
            },
          ],
        },
      ],
    });
    const next = await runDeclaredCheck(servingsCheck, ["a.card"], runtime);
    expect(next.passed).toBe(true);
  });

  it("stops a checker that outgrows its heap, and fails", async () => {
    const runtime = workspace({ "a.card": "" });
    const data = await runDeclaredCheck(
      withChecker("allocateForever"),
      ["a.card"],
      runtime,
      { ...CHECK_BOUNDS, memoryMb: 32 },
    );
    expect(data).toMatchObject({
      passed: false,
      steps: [
        {
          findings: [
            {
              rule: "check.memory",
              message: "the checker ran out of its 32 MB and was stopped",
            },
          ],
        },
      ],
    });
  });

  it("answers a checker that throws with a fixed message, never its own", async () => {
    const runtime = workspace({ "a.card": "", "b.card": "" });
    const data = await runDeclaredCheck(
      withChecker("throwSecret"),
      ["."],
      runtime,
    );
    expect(JSON.stringify(data)).not.toContain("hunter2");
    expect(data.steps.at(0)).toMatchObject({
      summary: "2 file(s) checked",
      findings: [
        {
          rule: "check.error",
          message: "the checker failed on this file",
          file: "a.card",
        },
        { rule: "check.error", file: "b.card" },
      ],
    });
  });

  it("keeps findings up to the bound as they arrive, counts the rest, and cuts long messages", async () => {
    const runtime = workspace({ "a.card": "" });
    const data = await runDeclaredCheck(
      withChecker("reportMillions"),
      ["a.card"],
      runtime,
    );
    expect(data.failures).toBe(1_000_000);
    expect(data.steps.at(0)?.findings).toHaveLength(100);
    expect(data.steps.at(0)?.omitted).toBe(999_900);
    expect(data.steps.at(0)?.findings.at(0)?.message).toHaveLength(1001);
  });

  it("fails, naming the file, when the checker ends its own worker", async () => {
    const runtime = workspace({ "a.card": "" });
    expect(
      await runDeclaredCheck(withChecker("exitWorker"), ["a.card"], runtime),
    ).toMatchObject({
      passed: false,
      steps: [
        {
          findings: [
            {
              rule: "check.error",
              message: "the checker's worker stopped",
              file: "a.card",
            },
          ],
        },
      ],
    });
  });

  it("counts findings past the bound across files", async () => {
    const runtime = workspace({ "a.card": "", "b.card": "" });
    const data = await runDeclaredCheck(servingsCheck, ["."], runtime, {
      ...CHECK_BOUNDS,
      findings: 1,
    });
    expect(data).toMatchObject({ failures: 2, steps: [{ omitted: 1 }] });
    expect(data.steps.at(0)?.findings).toHaveLength(1);
  });

  it("fails on output that is not a list of findings", async () => {
    const runtime = workspace({ "a.card": "" });
    expect(
      await runDeclaredCheck(withChecker("returnNothing"), ["a.card"], runtime),
    ).toMatchObject({
      passed: false,
      steps: [{ findings: [{ rule: "check.malformed" }] }],
    });
  });

  it("refuses a checker that cannot be loaded, with no detail from it", async () => {
    const runtime = workspace({ "a.card": "" });
    await expect(
      runDeclaredCheck(withChecker("noSuchExport"), ["a.card"], runtime),
    ).rejects.toMatchObject({
      code: "CONFIG_ERROR",
      message: "check servings cannot load its checker.",
    });
  });

  it("reads a file under the declared size bound only, which lowers the kernel's", async () => {
    const runtime = workspace({ "big.card": "x".repeat(50) });
    const data = await runDeclaredCheck(
      { ...servingsCheck, maxFileBytes: 10 },
      ["big.card"],
      runtime,
    );
    expect(data.steps.at(0)?.findings).toEqual([
      {
        severity: "failure",
        rule: "path.too-large",
        message: "is larger than 10 bytes, and was not read",
        file: "big.card",
      },
    ]);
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

  it("fails a named folder holding no file to read", async () => {
    const runtime = workspace({ "cards/notes.txt": "" });
    expect(
      await runDeclaredCheck(servingsCheck, ["cards"], runtime),
    ).toMatchObject({
      passed: false,
      steps: [
        {
          summary: "0 file(s) checked",
          findings: [
            {
              rule: "path.no-files",
              file: "cards",
              message: "holds no file ending in .card",
            },
          ],
        },
      ],
    });
  });

  it("refuses a path outside the workspace before starting a worker", async () => {
    const runtime = workspace({});
    await expect(
      runDeclaredCheck(servingsCheck, ["../x.card"], runtime),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});
