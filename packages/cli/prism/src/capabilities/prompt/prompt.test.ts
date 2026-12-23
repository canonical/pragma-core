import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import { listPromptSummaries } from "../../kernel/project/mcp/prompts/source.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { resolveSources } from "../../kernel/runtime/resolveSources.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import {
  bootFixtureRuntime,
  type FixtureGraph,
} from "../../testing/helpers/fixtureGraph.js";
import type { McpHarness } from "../../testing/helpers/projectMcp.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { capabilities } from "../index.js";

const FLAGS: GlobalFlags = {
  llm: false,
  autoLlm: false,
  format: "plain",
  verbose: false,
};

/**
 * A recipe graph carrying `ex:Prompt` workflow templates, in the terms the
 * example distribution's vocabulary declares (`ex:promptBody`,
 * `ex:promptArgument`, `ex:argName`, `ex:argRequired`).
 */
const PROMPT_TTL = `
@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Prompt a owl:Class .
ex:promptBody a owl:DatatypeProperty ; rdfs:domain ex:Prompt ; rdfs:range xsd:string .
ex:promptArgument a owl:ObjectProperty ; rdfs:domain ex:Prompt .
ex:argName a owl:DatatypeProperty ; rdfs:range xsd:string .
ex:argRequired a owl:DatatypeProperty ; rdfs:range xsd:boolean .

ex:prompt.cook-a-recipe a ex:Prompt ;
  rdfs:label "cook-a-recipe" ;
  rdfs:comment "Cook one recipe step by step." ;
  ex:promptBody "You are cooking {{recipeName}}. 1) recipe_lookup {{recipeName}} for its instructions. 2) Follow them in order." ;
  ex:promptArgument [ ex:argName "recipeName" ; rdfs:comment "The recipe to cook (e.g. Pancakes)." ; ex:argRequired false ] .

ex:prompt.plan-a-week a ex:Prompt ;
  rdfs:label "plan-a-week" ;
  rdfs:comment "Plan a week of meals." ;
  ex:promptBody "Plan {{days}} days of meals. 1) recipe_list to browse. 2) Pick one per day, varying the cuisine." ;
  ex:promptArgument [ ex:argName "days" ; rdfs:comment "How many days." ; ex:argRequired false ] .

ex:prompt.scale-a-recipe a ex:Prompt ;
  rdfs:label "scale-a-recipe" ;
  rdfs:comment "Scale a recipe to a number of servings." ;
  ex:promptBody "Scale {{recipeName}} to {{servings}} servings." ;
  ex:promptArgument [ ex:argName "recipeName" ; rdfs:comment "The recipe." ; ex:argRequired true ] ;
  ex:promptArgument [ ex:argName "servings" ; rdfs:comment "Servings wanted." ; ex:argRequired false ] .
`;

/** The authored prompt names (rdfs:label), sorted. */
const EXPECTED = ["cook-a-recipe", "plan-a-week", "scale-a-recipe"];

let fixture: FixtureGraph;
let mcp: McpHarness;

beforeAll(async () => {
  fixture = await bootFixtureRuntime({ ttl: PROMPT_TTL });
  mcp = await projectMcp(capabilities, fixture.cwd);
});

afterAll(async () => {
  await mcp.cleanup();
  await fixture.dispose();
});

describe("prompt content noun — prompt_list / prompt_lookup (PROTECTED)", () => {
  it("prompt_list resolves the authored ex:Prompt entities", async () => {
    const result = await mcp.callTool("prompt_list");
    const data = result.data as {
      prompts: { name: string; arguments: unknown[] }[];
    };
    expect(data.prompts.map((p) => p.name).sort()).toEqual(EXPECTED);
  });

  it("prompt_lookup returns the body + arguments of one prompt", async () => {
    const result = await mcp.callTool("prompt_lookup", {
      name: "cook-a-recipe",
    });
    const data = result.data as {
      name: string;
      body: string;
      arguments: { name: string; required?: boolean }[];
    };
    expect(data.name).toBe("cook-a-recipe");
    expect(data.body).toContain("{{recipeName}}");
    expect(data.arguments.map((a) => a.name)).toContain("recipeName");
  });

  it("prompt_lookup on a required-arg prompt reports the requirement", async () => {
    const result = await mcp.callTool("prompt_lookup", {
      name: "scale-a-recipe",
    });
    const data = result.data as {
      arguments: { name: string; required?: boolean }[];
    };
    const recipeName = data.arguments.find((a) => a.name === "recipeName");
    expect(recipeName?.required).toBe(true);
  });

  it("prompt_lookup on an unknown name errors with suggestions", async () => {
    const result = await mcp.callTool("prompt_lookup", { name: "nope" });
    expect(result.ok).toBe(false);
    const error = result.error as { code: string };
    expect(error.code).toBe("ENTITY_NOT_FOUND");
  });
});

describe("prompt — native MCP prompts surface (PROTECTED)", () => {
  it("prompts/list is non-empty, each with a description", async () => {
    const prompts = await mcp.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual(EXPECTED);
    for (const prompt of prompts) {
      expect(prompt.description, prompt.name).toBeTruthy();
    }
  });

  it("prompts/get returns the body store-backed, with arguments filled", async () => {
    const result = await mcp.getPrompt("cook-a-recipe", {
      recipeName: "Pancakes",
    });
    const first = result.messages[0] as {
      content: { type: string; text: string };
    };
    expect(first.content.text).toContain("Pancakes");
    expect(first.content.text).not.toContain("{{recipeName}}");
  });

  it("prompts/get on an unknown name throws", async () => {
    await expect(mcp.getPrompt("nope")).rejects.toThrow();
  });
});

describe("prompt — storeless native listing (PROTECTED)", () => {
  it("listing the prompts does NOT boot the store", async () => {
    const runtime = bootRuntime(FLAGS, fixture.cwd);
    const summaries = await listPromptSummaries(
      resolveSources(await runtime.loadConfig(), runtime.cwd),
    );
    expect(summaries.map((s) => s.name).sort()).toEqual(EXPECTED);
    expect(runtime.store.booted).toBe(false);
  });
});

/**
 * D1/D4 — cold-store convergence. The `prompt_list` tool is store-backed
 * (`needsStore`), so a cold store throws STORE_UNAVAILABLE through its pre-check;
 * native `prompts/list`/`prompts/get` must present the SAME diagnostic rather
 * than silently listing a stale index (D1) or reporting a bogus "not found"
 * (D4). A project that declares its own packs and has never built them is the
 * cold "configured but unbuilt" store — the row of the boot decision table
 * that must never be served the distribution's embedded graph.
 */
describe("prompt — cold-store convergence, tool + native agree (D1/D4)", () => {
  let cold: McpHarness;

  beforeAll(async () => {
    const cwd = mkdtempSync(join(tmpdir(), "pragma-prompt-cold-"));
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      `export default { packs: [{ name: "unbuilt", source: "file:///pragma-never-built" }] };\n`,
    );
    cold = await projectMcp(capabilities, cwd);
  });
  afterAll(async () => {
    await cold.cleanup();
  });

  it("prompt_list (tool) and prompts/list (native) BOTH surface STORE_UNAVAILABLE", async () => {
    const tool = await cold.callTool("prompt_list");
    expect(tool.ok).toBe(false);
    expect((tool.error as { code: string }).code).toBe("STORE_UNAVAILABLE");
    // The native list no longer diverges into a silent [] / stale index listing.
    await expect(cold.listPrompts()).rejects.toThrow(/store unavailable/i);
  });

  it("both surfaces carry the same `sources_update` recovery cold", async () => {
    const tool = await cold.callTool("prompt_list");
    const toolRecovery = (
      tool.error as { recovery?: { mcp?: { tool?: string } } }
    ).recovery;
    expect(toolRecovery?.mcp?.tool).toBe("sources_update");

    // Native carries the recovery in the JSON-RPC error `data` — never dropped.
    const nativeErr = await cold.listPrompts().then(
      () => undefined,
      (error: unknown) => error,
    );
    const data = (
      nativeErr as { data?: { recovery?: { mcp?: { tool?: string } } } }
    ).data;
    expect(data?.recovery?.mcp?.tool).toBe("sources_update");
  });

  it("native prompts/get reports STORE_UNAVAILABLE cold, not a bogus 'not found' (D4)", async () => {
    const error = await cold.getPrompt("cook-a-recipe").then(
      () => undefined,
      (caught: unknown) => caught as Error,
    );
    expect(error?.message).toMatch(/store unavailable/i);
    // The genuine-miss message must NOT mask the cold store.
    expect(error?.message).not.toMatch(/not found/i);
  });
});
