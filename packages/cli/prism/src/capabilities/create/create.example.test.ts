/**
 * `create` over the generators a distribution declares — the example's two
 * tiny generators (`testing/fixtures/example/generators.ts`) — through every
 * part of a declaration: verbs and params derived from the bindings, a choice
 * between leaves, a jailed output path, a path under a per-answer root, a
 * refused answer, a retired flag, MCP plan-first, the CLI tree, completion,
 * the reference syntax and the front door.
 */

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { placedNouns } from "../../kernel/project/cli/rootHelp.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { runCli } from "../../testing/helpers/runCli.js";
import { capabilities } from "../index.js";
import { bindingOf, CREATE_BINDINGS, CREATE_SURFACE } from "./constants.js";
import { createVerbs, runCreate } from "./create.verb.js";
import { createModule } from "./index.js";
import { pickGenerator } from "./pickGenerator.js";

const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-example-"));

/** A runtime for one create run in `cwd`, as a non-interactive CLI. */
const runtimeIn = (cwd: string): PragmaRuntime =>
  ({
    cwd,
    interaction: { isTTY: false, transport: "cli", yes: true },
  }) as unknown as PragmaRuntime;

/** Run one binding's verb to completion in `cwd`, writing for real. */
const create = async (
  noun: string,
  params: Record<string, unknown>,
  cwd: string,
): Promise<void> => {
  const prev = process.cwd();
  process.chdir(cwd);
  try {
    const outcome = await executeVerb(
      createVerbs[noun] as never,
      params,
      { dryRun: false, undo: false, yes: true },
      bootRuntime(TEST_FLAGS, cwd),
    );
    expect(outcome.exitCode, outcome.stderr).toBe(0);
  } finally {
    process.chdir(prev);
  }
};

describe("create over declared generators (PROTECTED)", () => {
  it("registers one verb per binding, in the declared order", () => {
    expect(Object.keys(createVerbs)).toEqual(["note", "card"]);
    expect(CREATE_BINDINGS.map((binding) => binding.noun)).toEqual([
      "note",
      "card",
    ]);
    expect(Object.keys(CREATE_SURFACE).sort()).toEqual([
      "card",
      "note/fancy",
      "note/plain",
    ]);
  });

  it("derives a choice param and the union of the leaves' prompts", () => {
    const params = createVerbs.note?.params ?? [];
    expect(params.map((param) => param.name)).toEqual([
      "style",
      "notePath",
      "title",
      "shout",
      "exclaim",
    ]);
    const style = params.find((param) => param.name === "style");
    expect(style).toMatchObject({
      kind: "enum",
      values: ["plain", "fancy"],
      required: true,
      positional: true,
    });
    // A prompt only one leaf declares names that leaf.
    expect(params.find((param) => param.name === "shout")?.doc).toMatch(
      /\(styles: fancy\)$/,
    );
  });

  it("spells examples with the distribution's name", () => {
    expect(createVerbs.note?.examples?.[0]?.cmd).toBe(
      "recipes create note plain notes/today",
    );
  });

  it("loads each declared path's generator through the distribution's loader", async () => {
    for (const binding of CREATE_BINDINGS) {
      for (const commandPath of binding.paths) {
        expect((await pickGenerator(commandPath)).meta.name).toBe(commandPath);
      }
    }
    await expect(pickGenerator("note/loud")).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
    });
  });

  it("asks for a reinstall when a generator package is missing", async () => {
    const { installedDistribution } = await import(
      "../../kernel/distribution/registry.js"
    );
    const distribution = installedDistribution() as {
      loadGenerators?: () => Promise<unknown>;
    };
    const original = distribution.loadGenerators;
    distribution.loadGenerators = () =>
      Promise.reject(
        Object.assign(new Error("Cannot find package '@example/notes'"), {
          code: "ERR_MODULE_NOT_FOUND",
        }),
      );
    try {
      await expect(pickGenerator("note/plain")).rejects.toMatchObject({
        code: "UNSUPPORTED",
        recovery: {
          message: "Reinstall recipes to restore its generator packages.",
        },
      });
    } finally {
      distribution.loadGenerators = original;
    }
  });

  it("writes the chosen leaf, dropping the choice from the answers", async () => {
    const cwd = freshCwd();
    await create(
      "note",
      { style: "fancy", notePath: "notes/a", title: "Hi", shout: true },
      cwd,
    );
    expect(readFileSync(join(cwd, "notes/a/NOTE.md"), "utf-8")).toContain(
      "# HI\n\n*fancy*\n",
    );
  });

  it("refuses an answer the chosen path declares refused", async () => {
    await expect(
      runCreate(
        "note/plain",
        { notePath: "notes/b", shout: true },
        runtimeIn(freshCwd()),
      ),
    ).rejects.toMatchObject({
      code: "UNSUPPORTED",
      message: "A plain note cannot shout. The --shout option is fancy-only.",
    });
  });

  it("jails the output path to the workspace", async () => {
    await expect(
      runCreate("note/plain", { notePath: "../escape" }, runtimeIn(freshCwd())),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
      recovery: { message: "The path must stay inside the workspace." },
    });
  });

  it("writes beneath the root an answer picks", async () => {
    const cwd = freshCwd();
    await create("card", { cardPath: "menus/brunch", kind: "big" }, cwd);
    expect(existsSync(join(cwd, "cards/big/menus/brunch.card"))).toBe(true);
    const plain = freshCwd();
    await create("card", { cardPath: "menus/lunch" }, plain);
    expect(existsSync(join(plain, "cards/menus/lunch.card"))).toBe(true);
  });

  it("maps an MCP call's noun and choice onto the command path, plan first", async () => {
    const verb = createVerbs.note;
    expect(verb).toBeDefined();
    await expect(
      Promise.resolve().then(() =>
        verb?.run({ style: "loud", notePath: "x" }, runtimeIn(freshCwd())),
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("places the noun on the front door with the declared summary", () => {
    expect(placedNouns(capabilities)).toContainEqual({
      noun: "create",
      group: "Generate code",
      summary: "Write notes and cards",
    });
  });

  it("names a retired flag's replacement, for the binding that spoke it only", () => {
    const retired = createModule?.retiredSyntax;
    expect(
      retired?.(["create", "note"], ["create", "note", "--style", "plain"]),
    ).toBe(
      "error: unknown option '--style' — the style is now a path segment: `recipes create note <plain|fancy> [note-path]` (create mirrors summon).",
    );
    expect(
      retired?.(["create", "card"], ["create", "card", "--style"]),
    ).toBeUndefined();
  });

  it("offers each leaf's registered flags and the choice to completion", () => {
    const children = createModule?.cliProjection?.completionChildren?.();
    expect(children?.note?.positionals?.[0]).toMatchObject({
      name: "style",
      values: ["plain", "fancy"],
    });
    expect(children?.card?.flags.map((flag) => flag.flag)).toContain("--kind");
  });

  it("states the reference syntax the mount registers", () => {
    const syntax = createModule?.cliProjection?.referenceSyntax?.([
      "create",
      "note",
    ]);
    expect(syntax?.usage).toBe("create note <style> [note-path] [options]");
    expect(bindingOf("card")?.output?.under?.otherwise).toBe("cards");
  });
});

describe("create through the mounted CLI tree (PROTECTED)", () => {
  it("scaffolds a leaf from its tree segments", () => {
    const cwd = freshCwd();
    const result = runCli(
      ["create", "note", "plain", "notes/c", "--title", "Hello", "--yes"],
      { cwd },
    );
    expect(result.exitCode, result.stderr).toBe(0);
    expect(readFileSync(join(cwd, "notes/c/NOTE.md"), "utf-8")).toContain(
      "# Hello\n",
    );
  });

  it("refuses the declared answer on the leaf that refuses it", () => {
    const result = runCli(
      ["create", "note", "plain", "notes/d", "--shout", "--yes"],
      { cwd: freshCwd() },
    );
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("A plain note cannot shout.");
  });

  it("answers the retired flag with its replacement", () => {
    const result = runCli(["create", "note", "--style", "plain"], {
      cwd: freshCwd(),
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("the style is now a path segment");
  });
});
