/**
 * Regression 0001: the VS Code family's per-user `mcp.json` — the location that
 * turned `--local` from a workaround back into a choice.
 *
 * `--local` used to be the ONLY way to get a pragma entry into VS Code, because
 * the registry row declared no global location at all. These cases pin both
 * bands and the `both` selection between them, on the real filesystem.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setupModule } from "../../capabilities/setup/setup.verb.js";
import { BIN_NAME } from "../../constants.js";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";

const FLAGS: GlobalFlags = {
  llm: false,
  autoLlm: false,
  format: "plain",
  verbose: false,
};
const YES = { dryRun: false, undo: false, yes: true };

const verbOf = (v: string): VerbSpec =>
  setupModule.verbs.find((s) => (s.path[1] ?? s.path[0]) === v) as VerbSpec;

describe("regression 0001 — VS Code family per-user mcp.json", () => {
  const roots: string[] = [];
  const tmp = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    roots.push(dir);
    return dir;
  };
  const stubPath = (): string => {
    const dir = tmp("pragma-reg0001-path-");
    writeFileSync(join(dir, BIN_NAME), "");
    return dir;
  };

  let prevHome: string | undefined;
  let prevPath: string | undefined;
  let prevXdg: string | undefined;
  let prevAppData: string | undefined;
  beforeEach(() => {
    prevHome = process.env.HOME;
    prevPath = process.env.PATH;
    prevXdg = process.env.XDG_CONFIG_HOME;
    prevAppData = process.env.APPDATA;
    process.env.HOME = tmp("pragma-reg0001-home-");
    process.env.PATH = stubPath();
    process.env.XDG_CONFIG_HOME = tmp("pragma-reg0001-xdg-");
    delete process.env.APPDATA;
  });
  afterEach(() => {
    process.env.HOME = prevHome;
    process.env.PATH = prevPath;
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    if (prevAppData === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = prevAppData;
    for (const dir of roots) rmSync(dir, { recursive: true, force: true });
    roots.length = 0;
  });

  /** The per-user file for one product, under the isolated XDG config home. */
  const userMcp = (product: string): string =>
    join(process.env.XDG_CONFIG_HOME as string, product, "User", "mcp.json");

  /**
   * The user-level signal that earns VS Code its global band: the per-user
   * directory a real install creates on first launch. A committed `.vscode/`
   * cannot stand in for it — see the pair of cases at the end of this block.
   */
  const installVscode = (product = "Code"): void => {
    mkdirSync(join(process.env.XDG_CONFIG_HOME as string, product, "User"), {
      recursive: true,
    });
  };

  it("--global reaches VS Code at $XDG_CONFIG_HOME/Code/User/mcp.json, under `servers`", async () => {
    const cwd = tmp("pragma-reg0001-proj-");
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    installVscode();
    const outcome = await executeVerb(
      verbOf("mcp"),
      { global: true },
      YES,
      bootRuntime(FLAGS, cwd),
    );
    expect(outcome.exitCode).toBe(0);
    const config = JSON.parse(readFileSync(userMcp("Code"), "utf-8"));
    // VS Code's own key, and a GLOBAL entry, so no `cwd` pins the machine
    // registration to whatever directory the run happened from.
    expect(config.servers?.[BIN_NAME]?.command).toBe(BIN_NAME);
    expect(config.servers?.[BIN_NAME]?.args).toEqual(["mcp", "serve"]);
    expect(config.servers?.[BIN_NAME]?.cwd).toBeUndefined();
    // The project file is untouched by a global run.
    expect(existsSync(join(cwd, ".vscode", "mcp.json"))).toBe(false);
  });

  it("--local still writes .vscode/mcp.json — the semantics did not change", async () => {
    const cwd = tmp("pragma-reg0001-proj-");
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    await executeVerb(
      verbOf("mcp"),
      { local: true },
      YES,
      bootRuntime(FLAGS, cwd),
    );
    const config = JSON.parse(
      readFileSync(join(cwd, ".vscode", "mcp.json"), "utf-8"),
    );
    expect(config.servers?.[BIN_NAME]?.cwd).toBe(cwd);
    expect(existsSync(userMcp("Code"))).toBe(false);
  });

  it("--scope both covers BOTH of VS Code's files, each with its own entry shape", async () => {
    // `--scope both` is two rows, not one merged band: the project row writes
    // `.vscode/mcp.json` with the `cwd` a per-repo registration pins, and the
    // global row writes the per-user file without one. (Inside the harnesses
    // layer, a `both` SELECTION resolves a dual-scope harness to its project
    // file alone — `configTargets.test.ts` pins that; this is the CLI's own
    // two-scope run, which is what the flag means here.)
    const cwd = tmp("pragma-reg0001-proj-");
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    installVscode();
    await executeVerb(
      verbOf("mcp"),
      { scope: "both" },
      YES,
      bootRuntime(FLAGS, cwd),
    );
    const project = JSON.parse(
      readFileSync(join(cwd, ".vscode", "mcp.json"), "utf-8"),
    );
    const user = JSON.parse(readFileSync(userMcp("Code"), "utf-8"));
    expect(project.servers?.[BIN_NAME]?.cwd).toBe(cwd);
    expect(user.servers?.[BIN_NAME]?.cwd).toBeUndefined();
  });

  it("VSCodium's per-user file is its OWN, detected by its own directory", async () => {
    // VSCodium is an MCP client row. Its user directory is the signal, and
    // `VSCodium/User/mcp.json` is the file — a bare `.vscode` project dir must
    // never stand in for it.
    installVscode("VSCodium");
    const outcome = await executeVerb(
      verbOf("mcp"),
      { global: true },
      YES,
      bootRuntime(FLAGS, tmp("pragma-reg0001-proj-")),
    );
    expect(outcome.exitCode).toBe(0);
    const config = JSON.parse(readFileSync(userMcp("VSCodium"), "utf-8"));
    expect(config.servers?.[BIN_NAME]?.command).toBe(BIN_NAME);
    // VS Code itself was not detected, so no `Code/User` file was invented.
    expect(existsSync(userMcp("Code"))).toBe(false);
  });

  /**
   * The global write has to be EARNED by a signal about the MACHINE. A
   * committed `.vscode/` travels with the repository, so on its own it would
   * have created a per-user VS Code config for every contributor who clones —
   * VS Code installed or not.
   */
  it("a committed .vscode/ and an empty home writes NO per-user file", async () => {
    const cwd = tmp("pragma-reg0001-proj-");
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    const outcome = await executeVerb(
      verbOf("mcp"),
      { global: true },
      YES,
      bootRuntime(FLAGS, cwd),
    );
    expect(outcome.exitCode).toBe(0);
    expect(existsSync(userMcp("Code"))).toBe(false);
    // The row says VS Code keeps no per-user config here, rather than inventing one.
    expect(outcome.stdout).toContain(
      "detected VS Code — keeps no per-user config here",
    );
  });

  it("a home with Code/User earns it, `.vscode/` or not", async () => {
    installVscode();
    const outcome = await executeVerb(
      verbOf("mcp"),
      { global: true },
      YES,
      bootRuntime(FLAGS, tmp("pragma-reg0001-proj-")),
    );
    expect(outcome.exitCode).toBe(0);
    const config = JSON.parse(readFileSync(userMcp("Code"), "utf-8"));
    expect(config.servers?.[BIN_NAME]?.command).toBe(BIN_NAME);
  });
});
