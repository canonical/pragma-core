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

  it("projects the declaration as a read-only verb beneath check", () => {
    expect(verb).toMatchObject({
      path: ["check", "servings"],
      summary: servingsCheck.summary,
      useWhen: servingsCheck.useWhen,
      example: servingsCheck.example,
      params: [
        {
          kind: "string[]",
          name: "card",
          doc: "A recipe card, or a folder of them",
          required: true,
          positional: true,
          complete: { kind: "files" },
        },
      ],
      examples: [
        { cmd: "recipes check servings cards", note: "every card in a folder" },
      ],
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

  it("ends the doc with the bounds it reads within", () => {
    expect(verb.doc).toBe(
      `${servingsCheck.doc} Reads at most 1000 files of up to 1 MiB each inside the workspace, and lists at most 100 findings.`,
    );
  });

  it("says only the bounds when the declaration has no doc, and no examples", () => {
    const { doc: _doc, examples: _examples, ...bare } = servingsCheck;
    const plain = createCheckVerb({ ...bare, maxFileBytes: 262_144 });
    expect(plain.doc).toBe(
      "Reads at most 1000 files of up to 256 KiB each inside the workspace, and lists at most 100 findings.",
    );
    expect(plain.examples).toEqual([]);
    const noted = createCheckVerb({
      ...bare,
      examples: [{ args: "check servings a.card" }],
    });
    expect(noted.examples).toEqual([{ cmd: "recipes check servings a.card" }]);
  });

  it("exits 1 on a failure and renders each finding with its rule", async () => {
    const outcome = await executeVerb(
      verb as never,
      { card: ["good.card", "bad.card"] },
      NO_MUTATION,
      bootRuntime(TEST_FLAGS, workspace()),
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

  it("is a tool that reports failure as an error and refuses a path outside the workspace", async () => {
    const module = {
      name: "check",
      verbs: [verb],
    } as unknown as CapabilityModule;
    const mcp = await projectMcp([module], workspace());
    const tools = await mcp.listTools();
    expect(tools.map((tool) => tool.name)).toContain("check_servings");

    const failed = await mcp.callToolResult("check_servings", {
      card: ["bad.card"],
    });
    expect(failed.isError).toBe(true);

    expect(
      await mcp.callTool("check_servings", { card: ["../outside.card"] }),
    ).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });
});
