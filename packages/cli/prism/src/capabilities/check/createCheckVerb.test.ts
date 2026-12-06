import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { CapabilityModule } from "../../kernel/spec/index.js";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { checkModule } from "./check.verb.js";
import createCheckVerb from "./createCheckVerb.js";

const NO_MUTATION = { dryRun: false, undo: false, yes: false };

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A workspace holding a good card and a bad one. */
function workspace(): string {
  const cwd = mkdtempSync(join(tmpdir(), "check-verb-"));
  temps.push(cwd);
  writeFileSync(join(cwd, "good.card"), "serves: 2\n");
  writeFileSync(join(cwd, "bad.card"), "bread\n");
  return cwd;
}

describe("createCheckVerb", () => {
  const verb = createCheckVerb(servingsCheck);

  it("projects the declaration as a read-only diagnostic verb beneath check", () => {
    expect(verb).toMatchObject({
      path: ["check", "servings"],
      summary: servingsCheck.summary,
      doc: servingsCheck.doc,
      useWhen: servingsCheck.useWhen,
      example: servingsCheck.example,
      params: [
        {
          kind: "string[]",
          name: "card",
          doc: "A recipe card file",
          required: true,
          positional: true,
          complete: { kind: "files" },
        },
      ],
      examples: [{ cmd: "recipes check servings cards/pancakes.card" }],
      capability: {
        needsStore: false,
        mutates: false,
        mcp: {
          expose: true,
          annotations: { readOnlyHint: true, openWorldHint: false },
        },
      },
    });
  });

  it("omits doc and examples the declaration leaves out", () => {
    const { doc: _doc, examples: _examples, ...bare } = servingsCheck;
    const plain = createCheckVerb(bare);
    expect(plain.doc).toBeUndefined();
    expect(plain.examples).toEqual([]);
  });

  it("is registered on the check module after check itself", () => {
    expect(checkModule.verbs.map((v) => v.path.join(" "))).toEqual([
      "check",
      "check servings",
    ]);
  });

  it("exits 1 on a failure and renders each finding with its rule", async () => {
    const cwd = workspace();
    const outcome = await executeVerb(
      verb as never,
      { card: ["good.card", "bad.card"] },
      NO_MUTATION,
      bootRuntime(TEST_FLAGS, cwd),
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toContain(
      "bad.card: states no servings (card.servings)",
    );
  });

  it("heads its Markdown with its command", async () => {
    const data = await verb.run(
      { card: ["good.card"] },
      bootRuntime(TEST_FLAGS, workspace()),
    );
    expect(verb.output.formatters.llm(data as never)).toMatch(
      /^## Check servings\n/,
    );
  });

  it("exits 0 when every card passes, headed by its command", async () => {
    const cwd = workspace();
    const outcome = await executeVerb(
      verb as never,
      { card: ["good.card"] },
      NO_MUTATION,
      bootRuntime({ ...TEST_FLAGS, format: "plain" }, cwd),
    );
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain("recipes check servings");
    expect(outcome.stdout).toContain("1 file(s) checked");
  });

  it("is a tool that reports failure as an error and refuses a path outside the workspace", async () => {
    const cwd = workspace();
    const module = {
      name: "check",
      verbs: [verb],
    } as unknown as CapabilityModule;
    const mcp = await projectMcp([module], cwd);
    const tools = await mcp.listTools();
    expect(tools.map((tool) => tool.name)).toContain("check_servings");

    const failed = await mcp.callToolResult("check_servings", {
      card: ["bad.card"],
    });
    expect(failed.isError).toBe(true);

    const escaped = await mcp.callTool("check_servings", {
      card: ["../outside.card"],
    });
    expect(escaped).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
  });
});
