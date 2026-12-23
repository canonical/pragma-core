/**
 * PROTECTED — MCP plan-first + confirm parity for `create`, on the example's
 * generators: a tool call WITHOUT `confirm` returns a plan
 * (`planOnly`/`confirmRequired`) and writes nothing; WITH `confirm: true` it
 * runs for real. The plan mirrors the CLI `--dry-run` preview (both filter
 * out Prompt effects).
 */

import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { createVerbs } from "./create.verb.js";
import { createModule } from "./index.js";

const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-mcp-"));

const NOTE = { style: "plain", notePath: "notes/button", title: "Button" };

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

/** Project the create module over MCP, serving from `dir`. */
async function serve(dir: string) {
  if (createModule === undefined) {
    throw new Error("expected createModule to be declared");
  }
  const mcp = await projectMcp([createModule], dir);
  cleanup = mcp.cleanup;
  return mcp;
}

/** Run `body` with `dir` as the process cwd. */
async function inDir<T>(dir: string, body: () => Promise<T>): Promise<T> {
  const prev = process.cwd();
  process.chdir(dir);
  try {
    return await body();
  } finally {
    process.chdir(prev);
  }
}

describe("create over MCP (PROTECTED)", () => {
  it("exposes create_note as mutating but NON-destructive", async () => {
    const mcp = await serve(freshCwd());
    const note = (await mcp.listTools()).find((t) => t.name === "create_note");
    expect(note).toBeDefined();
    // An unset destructiveHint on a non-read-only tool defaults to `true`,
    // so it must be emitted as false: create only writes new files.
    expect(note?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
  });

  it("schemas DERIVE from the prompts: the choice is a required enum with no default, the leaves' prompts join", async () => {
    const mcp = await serve(freshCwd());
    const tools = await mcp.listTools();
    const schema = tools.find((t) => t.name === "create_note")?.inputSchema as {
      properties?: Record<string, { enum?: string[]; default?: unknown }>;
      required?: string[];
    };
    expect(schema.properties?.style?.enum).toEqual(["plain", "fancy"]);
    expect(schema.properties?.style?.default).toBeUndefined();
    expect(schema.required ?? []).toContain("style");
    // The fancy-only prompts join the union.
    expect(Object.keys(schema.properties ?? {})).toEqual(
      expect.arrayContaining(["notePath", "title", "shout", "exclaim"]),
    );
    const card = tools.find((t) => t.name === "create_card")?.inputSchema as {
      properties?: Record<string, { enum?: string[]; default?: unknown }>;
    };
    expect(card.properties?.kind).toMatchObject({
      enum: ["small", "big"],
      default: "small",
    });
  });

  it("plan-first: no confirm → a plan, no files written", async () => {
    const dir = freshCwd();
    await inDir(dir, async () => {
      const mcp = await serve(dir);
      const result = await mcp.callTool("create_note", NOTE);
      expect(result.ok).toBe(true);
      expect(result.meta).toMatchObject({
        planOnly: true,
        confirmRequired: true,
      });
      const plan = (result.data as { plan: string[] }).plan;
      expect(plan.some((line) => line.includes("NOTE.md"))).toBe(true);
      expect(plan.some((line) => line.includes("Prompt"))).toBe(false);
      expect(readdirSync(dir)).toEqual([]);
    });
  });

  it("the plan payload is the FILTERED plan, not the interpreter transcript", async () => {
    // Read by an LLM on a token budget: the rows pass the shared
    // `visiblePlanEffects` filter the CLI preview applies, and stay
    // `describeEffect` strings.
    const dir = freshCwd();
    await inDir(dir, async () => {
      const mcp = await serve(dir);
      const result = await mcp.callTool("create_note", NOTE);
      const plan = (result.data as { plan: string[] }).plan;
      const body = plan.join("\n");
      expect(body).not.toContain("Check exists:");
      expect(body).not.toContain("Log [debug]");
      // The output directory is planned once.
      expect(plan.filter((line) => line.startsWith("Created "))).toEqual([
        "Created notes/button/",
      ]);
      // What the generator meant to say survives; what it whispered does not.
      expect(body).toContain("Log [info]: Writing a plain note: notes/button");
      expect(readdirSync(dir)).toEqual([]);
    });
  });

  it("confirm: true → runs for real and writes files", async () => {
    const dir = freshCwd();
    await inDir(dir, async () => {
      const mcp = await serve(dir);
      const result = await mcp.callTool("create_note", {
        ...NOTE,
        confirm: true,
      });
      expect(result.ok).toBe(true);
      expect(existsSync(join(dir, "notes/button/NOTE.md"))).toBe(true);
    });
  });

  it("a refused answer is refused over MCP too, writing nothing", async () => {
    const dir = freshCwd();
    await inDir(dir, async () => {
      const mcp = await serve(dir);
      const result = await mcp.callTool("create_note", {
        ...NOTE,
        shout: true,
        confirm: true,
      });
      expect(result.ok).toBe(false);
      expect(JSON.stringify(result)).toContain("A plain note cannot shout.");
      expect(readdirSync(dir)).toEqual([]);
    });
  });

  it("the MCP plan matches the CLI --dry-run preview", async () => {
    const dir = freshCwd();
    await inDir(dir, async () => {
      const mcp = await serve(dir);
      const mcpResult = await mcp.callTool("create_note", NOTE);
      const mcpPlan = (mcpResult.data as { plan: string[] }).plan;
      const cliOutcome = await executeVerb(
        createVerbs.note as unknown as VerbSpec,
        NOTE,
        { dryRun: true, undo: false, yes: false },
        bootRuntime({ ...TEST_FLAGS, format: "json" }, dir),
      );
      // The two STRUCTURED surfaces carry one plan, string for string.
      const cliPlan = (
        JSON.parse(cliOutcome.stdout as string) as {
          data: { plan: string[] };
        }
      ).data.plan;
      expect(mcpPlan).toEqual(cliPlan);
    });
  });
});
