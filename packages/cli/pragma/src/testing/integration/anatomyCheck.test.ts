/**
 * `check anatomy`, the check this distribution declares: it reads anatomy
 * files through the anatomy package's own checker, reports with `check`'s
 * verdict, is offered as a tool, and reads nothing outside the workspace.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bootRuntime,
  type CapabilityModule,
  capabilities,
  executeVerb,
  projectMcp,
  TEST_FLAGS,
} from "@canonical/prism-cli/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROKEN_ANATOMY,
  manyKeysAnatomy,
  VALID_ANATOMY,
} from "../fixtures/anatomy.js";

const NO_MUTATION = { dryRun: false, undo: false, yes: false };

const checkModule = capabilities.find(
  (module) => module.name === "check",
) as CapabilityModule;
const anatomyVerb = checkModule.verbs.find(
  (verb) => verb.path.join(" ") === "check anatomy",
);

let cwd: string;

beforeAll(() => {
  cwd = mkdtempSync(join(tmpdir(), "anatomy-check-"));
  mkdirSync(join(cwd, "blocks"));
  writeFileSync(join(cwd, "blocks", "card.anatomy.yaml"), VALID_ANATOMY);
  writeFileSync(join(cwd, "blocks", "button.anatomy.yaml"), BROKEN_ANATOMY);
  writeFileSync(join(cwd, "notes.yaml"), VALID_ANATOMY);
});

afterAll(() => {
  rmSync(cwd, { recursive: true, force: true });
});

describe("check anatomy", () => {
  it("refuses a missing file, or one that is not an anatomy, as misuse", async () => {
    // INVALID_INPUT is the usage error the command line exits 2 on.
    for (const path of ["blocks/gone.anatomy.yaml", "notes.yaml"]) {
      await expect(
        executeVerb(
          anatomyVerb as never,
          { path: [path] },
          NO_MUTATION,
          bootRuntime(TEST_FLAGS, cwd),
        ),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
  });

  it("checks the largest anatomy it reads, keys by the ten thousand, in seconds", async () => {
    writeFileSync(join(cwd, "wide.anatomy.yaml"), manyKeysAnatomy(10_000));
    const started = performance.now();
    const outcome = await executeVerb(
      anatomyVerb as never,
      { path: ["wide.anatomy.yaml"] },
      NO_MUTATION,
      bootRuntime({ ...TEST_FLAGS, format: "json" }, cwd),
    );
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(outcome.exitCode).toBe(0);
  });

  it("passes a valid anatomy and exits 0", async () => {
    const outcome = await executeVerb(
      anatomyVerb as never,
      { path: [join("blocks", "card.anatomy.yaml")] },
      NO_MUTATION,
      bootRuntime({ ...TEST_FLAGS, format: "json" }, cwd),
    );
    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout ?? "")).toMatchObject({
      data: {
        passed: true,
        steps: [{ id: "anatomy", summary: "1 file(s) checked" }],
      },
    });
  });

  it("reports a broken anatomy in a folder with its rule and position, and exits 1", async () => {
    const outcome = await executeVerb(
      anatomyVerb as never,
      { path: ["blocks"] },
      NO_MUTATION,
      bootRuntime({ ...TEST_FLAGS, format: "json" }, cwd),
    );
    expect(outcome.exitCode).toBe(1);
    expect(JSON.parse(outcome.stdout ?? "")).toMatchObject({
      data: {
        passed: false,
        failures: 1,
        steps: [
          {
            summary: "2 file(s) checked",
            findings: [
              {
                severity: "failure",
                rule: "value.primitiveNotLast",
                file: join("blocks", "button.anatomy.yaml"),
                line: 4,
                column: 23,
              },
            ],
          },
        ],
      },
    });
  });

  it("is the check_anatomy tool, which reads nothing outside the workspace", async () => {
    const mcp = await projectMcp([checkModule], cwd);
    const tool = (await mcp.listTools()).find(
      (entry) => entry.name === "check_anatomy",
    );
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true });
    const passed = await mcp.callToolResult("check_anatomy", {
      path: [join("blocks", "card.anatomy.yaml")],
    });
    expect(passed.isError).not.toBe(true);
    expect(
      await mcp.callTool("check_anatomy", {
        path: [join(cwd, "blocks", "card.anatomy.yaml")],
      }),
    ).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(
      await mcp.callTool("check_anatomy", { path: ["../../etc/passwd"] }),
    ).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });
});
