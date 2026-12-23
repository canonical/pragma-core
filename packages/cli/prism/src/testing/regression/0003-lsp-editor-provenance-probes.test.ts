/**
 * Regression 0003: how each VS Code-family editor was found — the provenance
 * both surfaces print.
 *
 * A machine that reported "no editor found" while having the editor is the
 * defect these three probes exist for, and "which one found it" is the fact
 * that tells a user whose run did nothing which of the two happened.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dryRun, type Effect } from "@canonical/task";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRoots } from "../../capabilities/setup/buildPlan.js";
import { buildSetupRun } from "../../capabilities/setup/operations/setupGenerator.js";
import {
  composeLsp,
  describeEditorSource,
  detectLsp,
  firstLspBlock,
  lspBlockReason,
  lspUninstallRemedy,
  selectedEditors,
} from "../../capabilities/setup/operations/setupLsp.js";
import { BIN_NAME } from "../../constants.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";

const FLAGS: GlobalFlags = {
  llm: false,
  autoLlm: false,
  format: "plain",
  verbose: false,
};

describe("regression 0003 — LSP editor provenance probes", () => {
  const roots: string[] = [];
  const tmp = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    roots.push(dir);
    return dir;
  };
  const stubPath = (): string => {
    const dir = tmp("pragma-reg0003-path-");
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
    process.env.HOME = tmp("pragma-reg0003-home-");
    process.env.PATH = stubPath();
    process.env.XDG_CONFIG_HOME = tmp("pragma-reg0003-xdg-");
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

  it("names `via PATH` and the CLI file, on the child row", async () => {
    const stubDir = stubPath();
    writeFileSync(join(stubDir, "codium"), "");
    process.env.PATH = stubDir;
    const { plan } = await buildSetupRun(
      bootRuntime(FLAGS, tmp("pragma-reg0003-proj-")),
      "lsp",
      "global",
    );
    const child = plan.rows
      .find((r) => r.target === "lsp")
      ?.children?.find((c) => c.key === "codium");
    expect(child?.label).toContain("via PATH");
    expect(child?.label).toContain(join(stubDir, "codium"));
  });

  it("finds a macOS install inside its app bundle, and sideloads THAT path", async () => {
    // The colleague's machine: VS Code installed, nothing on PATH, because the
    // palette's "Install 'code' command in PATH" is opt-in. The darwin arm
    // cannot run on this host, so the platform is injected — which is exactly
    // what the seam is for.
    const home = tmp("pragma-reg0003-darwin-home-");
    const bundleBin = join(
      home,
      "Applications",
      "Visual Studio Code.app",
      "Contents",
      "Resources",
      "app",
      "bin",
    );
    mkdirSync(bundleBin, { recursive: true });
    writeFileSync(join(bundleBin, "code"), "");
    const detection = await detectLsp(tmp("pragma-reg0003-proj-"), {
      platform: {
        platform: "darwin",
        env: {},
        home,
        isWsl: false,
      },
    });
    expect(detection.editors.map((e) => [e.editor.id, e.foundBy])).toEqual([
      ["vscode", "bundle"],
    ]);
    const bundleEditor = detection.editors.at(0);
    if (bundleEditor === undefined) {
      throw new Error("expected one bundle-detected editor");
    }
    expect(bundleEditor.block).toBeUndefined();
    expect(detection.state).toBe("absent");
    expect(
      describeEditorSource(bundleEditor, {
        global: home,
        project: "/p",
      }),
    ).toBe(
      "via app bundle (~/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code)",
    );

    const execs = dryRun(composeLsp(detection)).effects.filter(
      (e) => e._tag === "Exec",
    ) as (Effect & { _tag: "Exec"; command: string })[];
    // The bundle CLI is on no PATH, so the bare name would spawn nothing.
    expect(execs.map((e) => e.command)).toEqual([
      "bun",
      join(bundleBin, "code"),
    ]);
  });

  it("an editor found ONLY by its user directory is a skip naming the palette command", async () => {
    // A fresh install: no CLI anywhere, no extensions folder, just the
    // configuration directory the editor made on first launch. Nothing can be
    // installed through a directory, and the remedy is the one command that
    // changes that.
    const rt = bootRuntime(FLAGS, tmp("pragma-reg0003-proj-"));
    mkdirSync(join(process.env.XDG_CONFIG_HOME as string, "Code", "User"), {
      recursive: true,
    });
    const detection = await detectLsp(rt.cwd);
    expect(detection.editors.map((e) => [e.editor.id, e.foundBy])).toEqual([
      ["vscode", "user-dir"],
    ]);
    // No BLOCK: nothing is wrong with the folder. The provenance itself is why
    // nothing can be installed — there is no CLI to run.
    const userDirEditor = detection.editors.at(0);
    if (userDirEditor === undefined) {
      throw new Error("expected one user-dir-detected editor");
    }
    expect(userDirEditor.block).toBeUndefined();
    expect(describeEditorSource(userDirEditor, await resolveRoots(rt))).toBe(
      "via user directory",
    );

    const { plan } = await buildSetupRun(rt, "lsp", "global");
    const row = plan.rows.find((r) => r.target === "lsp");
    expect(row?.action).toBe("skip");
    expect(row?.reason).toContain("no command-line launcher");
    expect(row?.children?.[0]?.action).toBe("skip");
    // The ROW headline names the editor; the child's own reason does not,
    // because its label already has — the name once per line, not three times.
    expect(row?.reason).toBe(
      "VS Code: no command-line launcher — found only its user directory",
    );
    expect(row?.children?.[0]?.reason).toBe(
      "no command-line launcher — found only its user directory",
    );
    expect(row?.children?.[0]?.label).toContain("VS Code");
    // And the row is not offered: there is nothing to select into doing.
    expect(row?.selected).toBe(false);
  });

  it("the palette remedy names the editor's own CLI, and nothing composes", async () => {
    const rt = bootRuntime(FLAGS, tmp("pragma-reg0003-proj-"));
    mkdirSync(join(process.env.XDG_CONFIG_HOME as string, "VSCodium", "User"), {
      recursive: true,
    });
    const detection = await detectLsp(rt.cwd);
    const remedy = firstLspBlock(detection)?.remedy;
    expect(remedy).toContain("Install 'codium' command in PATH");
    // The remedy unifies on "run this again", matching the skills and no-editor
    // skips, rather than naming the forward verb in the middle of an install.
    expect(remedy).toContain("then run this again");
    expect(remedy).not.toContain("\n");
    expect(dryRun(composeLsp(detection)).effects).toEqual([]);
    expect(selectedEditors(detection)).toEqual([]);
  });

  it("reports no block for a machine whose editors are all actionable", async () => {
    // The negative of every case above: a plain PATH hit is not blocked, so
    // there is no headline and no remedy to print — and no uninstall command
    // either, since nothing here carries a copy.
    const stubDir = stubPath();
    writeFileSync(join(stubDir, "codium"), "");
    process.env.PATH = stubDir;
    const detection = await detectLsp(tmp("pragma-reg0003-proj-"));
    expect(firstLspBlock(detection)).toBeUndefined();
    const stubEditor = detection.editors.at(0);
    if (stubEditor === undefined) {
      throw new Error("expected one stub-detected editor");
    }
    expect(lspBlockReason(stubEditor)).toBeUndefined();
    expect(lspUninstallRemedy(detection)).toBeUndefined();
  });
});
