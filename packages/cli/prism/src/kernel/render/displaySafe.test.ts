/**
 * Graph data and echoed input reach a terminal without their control
 * characters: a recipe titled with an OSC sequence lists and looks up clean
 * in plain and llm, stays exact (escaped) in JSON, and an error echoing it
 * prints clean too.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capabilities } from "../../capabilities/index.js";
import { RECIPE_TTL } from "../../testing/fixtures/packs/recipe.js";
import {
  bootFixtureRuntime,
  type FixtureGraph,
} from "../../testing/helpers/fixtureGraph.js";
import { PragmaError } from "../error/PragmaError.js";
import { renderErrorLlm, renderErrorPlain } from "../error/renderError.js";
import { executeVerb } from "../project/cli/dispatch.js";
import type { GlobalFlags } from "../runtime/types.js";
import type { VerbSpec } from "../spec/types.js";
import { displaySafe, displaySafeData } from "./displaySafe.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const OSC_TITLE = `Toast${ESC}]0;pwned${BEL}${ESC}[31m`;
const UNSAFE = [ESC, BEL, String.fromCharCode(0x9b), "‮"];

const hasUnsafe = (text: string): boolean =>
  UNSAFE.some((char) => text.includes(char));

let graph: FixtureGraph;
beforeAll(async () => {
  graph = await bootFixtureRuntime({
    ttl: `${RECIPE_TTL}\nex:toast a ex:Recipe ; ex:title "${OSC_TITLE.replaceAll(ESC, "\\u001b").replaceAll(BEL, "\\u0007")}" ; ex:cuisine "breakfast" .\n`,
  });
}, 60_000);
afterAll(async () => {
  await graph.dispose();
});

const verb = (path: string): VerbSpec =>
  capabilities
    .flatMap((module) => [...module.verbs])
    .find((v) => v.path.join(" ") === path) as VerbSpec;

const run = async (path: string, params: object, flags: Partial<GlobalFlags>) =>
  executeVerb(
    verb(path),
    params as Record<string, unknown>,
    { dryRun: false, undo: false, yes: true },
    {
      ...graph.runtime,
      globalFlags: { ...graph.runtime.globalFlags, ...flags },
    },
  );

describe("printed formats strip control characters at the boundary (PROTECTED)", () => {
  it("lists a hostile title clean in plain and llm, exact in JSON", async () => {
    const plain = await run("recipe list", {}, { format: "plain", llm: false });
    expect(plain.stdout).toContain("Toast]0;pwned[31m");
    expect(hasUnsafe(plain.stdout ?? "")).toBe(false);
    const llm = await run("recipe list", {}, { format: "llm", llm: true });
    expect(llm.stdout).toContain("Toast");
    expect(hasUnsafe(llm.stdout ?? "")).toBe(false);
    const json = await run("recipe list", {}, { format: "json", llm: false });
    expect(json.stdout).toBeDefined();
    expect(JSON.stringify(JSON.parse(json.stdout ?? ""))).toContain(
      "\\u001b]0;pwned",
    );
  });

  it("strips an error's echoed input", () => {
    const error = new PragmaError({
      code: "INVALID_INPUT",
      message: `Unknown recipe "${OSC_TITLE}".`,
    });
    expect(hasUnsafe(renderErrorPlain(error))).toBe(false);
    expect(hasUnsafe(renderErrorLlm(error))).toBe(false);
  });

  it("keeps newlines and tabs, and leaves non-string data alone", () => {
    expect(displaySafe(`a\tb\nc${ESC}`)).toBe("a\tb\nc");
    expect(displaySafeData({ n: 1, list: [`x${BEL}`], at: null })).toEqual({
      n: 1,
      list: ["x"],
      at: null,
    });
  });
});
