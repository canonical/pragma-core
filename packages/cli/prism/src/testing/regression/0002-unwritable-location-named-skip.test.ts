/**
 * Regression 0002: a location `setup` must not write — Nix-managed, or
 * read-only — is a named skip with an actionable remedy, not a raw failure.
 *
 * Both used to be a `failed` row carrying a raw fs message and no next step,
 * on a machine configured exactly as its owner intends. The probe runs BEFORE
 * anything is composed, so both are named skips whose remedy is the one action
 * that works there.
 *
 * The Nix cases drive the `FsProbe` seam: no CI host has a `/nix/store`, and
 * the point of the block is that the decision is made by the DIRECTORY, so a
 * fixture that says "this path resolves into the store" is the whole input.
 */

import { type SpawnSyncReturns, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dryRun } from "@canonical/task";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveRoots } from "../../capabilities/setup/buildPlan.js";
import { buildSetupRun } from "../../capabilities/setup/operations/setupGenerator.js";
import {
  composeLsp,
  detectLsp,
  lspVsixPath,
  ownedLspEditors,
} from "../../capabilities/setup/operations/setupLsp.js";
import {
  composeMcp,
  detectMcp,
  firstMcpBlock,
} from "../../capabilities/setup/operations/setupMcp.js";
import type { Roots } from "../../capabilities/setup/plan.js";
import { setupModule } from "../../capabilities/setup/setup.verb.js";
import {
  findTarget,
  type TargetDefinition,
} from "../../capabilities/setup/targets.js";
import type { Scope } from "../../capabilities/setup/types.js";
import { BIN_NAME } from "../../constants.js";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { storeProbe } from "../helpers/fsProbe.js";

const FLAGS: GlobalFlags = {
  llm: false,
  autoLlm: false,
  format: "plain",
  verbose: false,
};
const YES = { dryRun: false, undo: false, yes: true };

const verbOf = (v: string): VerbSpec =>
  setupModule.verbs.find((s) => (s.path[1] ?? s.path[0]) === v) as VerbSpec;

const notRoot = it.skipIf(
  process.getuid?.() === 0 || process.platform === "win32",
);

const HOST_PATH = process.env.PATH ?? "";
const onHost = (
  command: string,
  args: readonly string[],
): SpawnSyncReturns<string> =>
  spawnSync(command, [...args], {
    encoding: "utf-8",
    env: { ...process.env, PATH: HOST_PATH },
  });

const withNix = it.skipIf(
  onHost("nix-instantiate", ["--version"]).error !== undefined,
);

describe("regression 0002 — unwritable or Nix-managed location is a named skip", () => {
  const roots: string[] = [];
  const tmp = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    roots.push(dir);
    return dir;
  };
  const stubPath = (): string => {
    const dir = tmp("pragma-reg0002-path-");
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
    process.env.HOME = tmp("pragma-reg0002-home-");
    process.env.PATH = stubPath();
    process.env.XDG_CONFIG_HOME = tmp("pragma-reg0002-xdg-");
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

  /** One row's forward draft, straight off the target table. */
  const draftOf = <D>(
    id: "mcp" | "lsp",
    detection: D,
    scope: Scope,
    rootsArg: Roots,
  ) =>
    (findTarget(id) as unknown as TargetDefinition<D>).plan(
      detection,
      scope,
      rootsArg,
    );

  /** One row's removal draft, straight off the target table. */
  const removalDraftOf = <D>(
    id: "mcp" | "lsp",
    detection: D,
    scope: Scope,
    rootsArg: Roots,
  ) =>
    (findTarget(id) as unknown as TargetDefinition<D>).removalPlan(
      detection,
      scope,
      rootsArg,
    );

  it("mcp: a store-managed config file is a row SKIP whose remedy is the entry itself", async () => {
    const cwd = tmp("pragma-reg0002-proj-");
    mkdirSync(join(cwd, ".vscode"), { recursive: true });
    const xdg = process.env.XDG_CONFIG_HOME as string;
    // The user-level signal that earns the global band (a committed `.vscode/`
    // does not), so there IS a per-user file for the probe to block.
    mkdirSync(join(xdg, "Code", "User"), { recursive: true });
    const rt = bootRuntime(FLAGS, cwd);
    const detection = await detectMcp(rt, "global", storeProbe(xdg));
    const draft = draftOf("mcp", detection, "global", await resolveRoots(rt));

    expect(draft.action).toBe("skip");
    expect(draft.reason).toContain("managed by Nix");
    expect(draft.reason).toContain("/nix/store/");
    // The remedy is the EXACT entry a write would have emitted, through the
    // group's own serializer — so what the user pastes into their config
    // classifies as `registered` next time, not as drift to "repair" forever.
    expect(draft.remedy).toContain('"servers"');
    expect(draft.remedy).toContain(`"${BIN_NAME}"`);
    expect(draft.remedy).toContain('"mcp","serve"');
    // One line, because the renderer prints one dim line.
    expect(draft.remedy).not.toContain("\n");
    // The child says so too, rather than offering an `add` that cannot happen.
    expect(draft.children?.map((c) => c.action)).toEqual(["skip"]);

    // And nothing is composed: the file is never opened.
    const { effects } = dryRun(composeMcp(detection, detection.groups));
    expect(effects).toEqual([]);
  });

  it("mcp: --undo over a store-managed file that holds the entry is a SKIP, not 'no entry'", async () => {
    // The entry is genuinely there, so "no entry to remove" would be false;
    // the file cannot be written, so the reversal cannot be composed either.
    const cwd = tmp("pragma-reg0002-proj-");
    const xdg = process.env.XDG_CONFIG_HOME as string;
    const userDir = join(xdg, "Code", "User");
    mkdirSync(userDir, { recursive: true });
    writeFileSync(
      join(userDir, "mcp.json"),
      JSON.stringify({
        servers: { [BIN_NAME]: { command: BIN_NAME, args: ["mcp", "serve"] } },
      }),
    );
    const rt = bootRuntime(FLAGS, cwd);
    const detection = await detectMcp(rt, "global", storeProbe(xdg));
    const draft = removalDraftOf(
      "mcp",
      detection,
      "global",
      await resolveRoots(rt),
    );

    expect(draft.action).toBe("skip");
    expect(draft.reason).toContain("managed by Nix");
    expect(draft.detail).not.toContain("no entry to remove");
  });

  it("mcp: --undo over a store-managed file WITHOUT the entry has nothing to remove", async () => {
    // The negative: a blocked file that never held the entry is not a finding
    // for the removal, so the row stays the ordinary "nothing to remove".
    const cwd = tmp("pragma-reg0002-proj-");
    const xdg = process.env.XDG_CONFIG_HOME as string;
    mkdirSync(join(xdg, "Code", "User"), { recursive: true });
    const rt = bootRuntime(FLAGS, cwd);
    const detection = await detectMcp(rt, "global", storeProbe(xdg));
    const draft = removalDraftOf(
      "mcp",
      detection,
      "global",
      await resolveRoots(rt),
    );

    expect(draft.action).toBe("none");
    expect(draft.detail).toBe("no entry to remove");
  });

  it("mcp: a blocked TOML config gets its entry as TOML, not as JSON", async () => {
    // Codex keeps `config.toml`. A JSON body pasted into it is not an entry,
    // it is a syntax error — and this row's whole job is to say what to write.
    const cwd = tmp("pragma-reg0002-proj-");
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    const rt = bootRuntime(FLAGS, cwd);
    const detection = await detectMcp(rt, "project", storeProbe(cwd));
    const draft = draftOf("mcp", detection, "project", await resolveRoots(rt));

    expect(draft.action).toBe("skip");
    // TOML's dotted-key inline table: the same entry the writer's
    // `[mcp_servers.<bin>]` table holds, in the one-line form a remedy can
    // print — and through the same value formatter, so the quoting matches.
    expect(draft.remedy).toContain(`mcp_servers.${BIN_NAME} = {`);
    expect(draft.remedy).toContain(`command = "${BIN_NAME}"`);
    expect(draft.remedy).toContain('args = ["mcp", "serve"]');
    expect(draft.remedy).not.toContain('{"mcp_servers"');
    expect(draft.remedy).not.toContain("\n");
  });

  it("mcp: reports no block for a scope whose files are all writable", async () => {
    // The negative: with nothing blocked there is no reason and no remedy to
    // print, so the row falls through to its ordinary answer.
    const cwd = tmp("pragma-reg0002-proj-");
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    const rt = bootRuntime(FLAGS, cwd);
    const detection = await detectMcp(rt, "project");
    expect(firstMcpBlock(detection, await resolveRoots(rt))).toBeUndefined();
  });

  notRoot(
    "mcp: the blocked row exits 0 through the real verb, with nothing written",
    async () => {
      // A read-only directory, for real — the block is a property of the
      // filesystem, so at least one case has to meet one.
      const cwd = tmp("pragma-reg0002-proj-");
      mkdirSync(join(cwd, ".cursor"), { recursive: true });
      const home = process.env.HOME as string;
      const cursorDir = join(home, ".cursor");
      mkdirSync(cursorDir, { recursive: true });
      chmodSync(cursorDir, 0o500);
      try {
        const outcome = await executeVerb(
          verbOf("mcp"),
          { global: true },
          YES,
          bootRuntime(FLAGS, cwd),
        );
        expect(outcome.exitCode).toBe(0);
        expect(outcome.stdout).toContain("skipped");
        expect(outcome.stdout).toContain("is not writable");
        expect(existsSync(join(cursorDir, "mcp.json"))).toBe(false);
      } finally {
        chmodSync(cursorDir, 0o700);
      }
    },
  );

  it("lsp: a store-managed extensions folder is a row SKIP naming the VSIX and the snippet", async () => {
    const stubDir = stubPath();
    writeFileSync(join(stubDir, "codium"), "");
    process.env.PATH = stubDir;
    const home = process.env.HOME as string;
    const extensions = join(home, ".vscode-oss", "extensions");
    mkdirSync(extensions, { recursive: true });
    const rt = bootRuntime(FLAGS, tmp("pragma-reg0002-proj-"));
    const detection = await detectLsp(rt.cwd, {
      probe: storeProbe(extensions),
    });
    const draft = draftOf("lsp", detection, "global", await resolveRoots(rt));

    expect(draft.action).toBe("skip");
    expect(draft.reason).toContain("managed by Nix");
    // There is no marketplace listing, so the remedy cannot name an id: it
    // gives a home-manager user both halves — where the file comes from, and
    // the attribute that installs it.
    expect(draft.remedy).toContain("buildVscodeExtension");
    expect(draft.remedy).toContain(lspVsixPath(detection));
    expect(draft.remedy).not.toContain("\n");
    // The five attributes `buildVscodeExtension` has no defaults for, and the
    // quoted path: an unquoted Nix path literal cannot carry the `@` in
    // `@canonical/…` (it is a parse error), so `src` goes through
    // `builtins.path`. The `--parse` case below is the proof.
    for (const attr of [
      'name = "recipes-lsp-extension"',
      "version = ",
      'vscodeExtPublisher = "example"',
      'vscodeExtName = "recipes-lsp-extension"',
      'vscodeExtUniqueId = "example.recipes-lsp-extension"',
      "src = builtins.path { path = ",
    ]) {
      expect(draft.remedy).toContain(attr);
    }
    // And it says which one the user must fill in.
    expect(draft.remedy).toContain("version from the fetched package.json");
    // Nothing is composed, and the reversal owns nothing either.
    expect(dryRun(composeLsp(detection)).effects).toEqual([]);
    expect(ownedLspEditors(detection)).toEqual([]);
  });

  withNix("lsp: the Nix remedy's expression really parses as Nix", async () => {
    // The remedy is a line a user pastes into their own config, so "it looks
    // like Nix" is not the bar. The sketch this replaced was a parse error
    // twice over (an unquoted path with an `@` in it, and no `name`), and a
    // remedy that cannot be used is worse than none. `nix-instantiate
    // --parse` is the parser itself; where it is not installed the case
    // stands down and the structural assertions above stand.
    const stubDir = stubPath();
    writeFileSync(join(stubDir, "codium"), "");
    process.env.PATH = stubDir;
    const extensions = join(
      process.env.HOME as string,
      ".vscode-oss",
      "extensions",
    );
    mkdirSync(extensions, { recursive: true });
    const rt = bootRuntime(FLAGS, tmp("pragma-reg0002-proj-"));
    const detection = await detectLsp(rt.cwd, {
      probe: storeProbe(extensions),
    });
    const remedy = draftOf("lsp", detection, "global", await resolveRoots(rt))
      .remedy as string;
    // The remedy is prose plus the expression; the expression starts at the
    // attribute path the user assigns.
    const expr = remedy.slice(remedy.indexOf("programs.vscode"));
    // Bound as a function argument so `--parse` is all that is exercised:
    // `pkgs` is the caller's, and nothing here should be evaluated.
    const file = join(tmp("pragma-reg0002-nix-"), "snippet.nix");
    writeFileSync(file, `{ pkgs }: { ${expr} }\n`);
    const result = onHost("nix-instantiate", ["--parse", file]);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  notRoot(
    "lsp: a read-only extensions folder is a skip the WIZARD omits the editor from",
    async () => {
      // End to end over the real filesystem, and the reason the child prompt
      // filters skips: summon's choice shape has no disabled state, so an
      // offered editor is one the user can select into doing nothing.
      const stubDir = stubPath();
      writeFileSync(join(stubDir, "code"), "");
      writeFileSync(join(stubDir, "codium"), "");
      process.env.PATH = stubDir;
      const home = process.env.HOME as string;
      const blocked = join(home, ".vscode-oss", "extensions");
      mkdirSync(blocked, { recursive: true });
      chmodSync(blocked, 0o500);
      try {
        const { plan, generator } = await buildSetupRun(
          bootRuntime(FLAGS, tmp("pragma-reg0002-proj-")),
          "lsp",
          "global",
        );
        const row = plan.rows.find((r) => r.target === "lsp");
        // VS Code is installable, so the ROW is still an install — only the
        // one blocked editor is a skip, carrying its own reason.
        expect(row?.action).toBe("install");
        const codium = row?.children?.find((c) => c.key === "codium");
        expect(codium?.action).toBe("skip");
        expect(codium?.reason).toContain("not writable");
        const editors = generator.prompts.find(
          (pr) => pr.name === "lspEditors",
        );
        expect(editors?.choices?.map((c) => c.value)).toEqual(["code"]);
        expect(editors?.default).toEqual(["code"]);
      } finally {
        chmodSync(blocked, 0o700);
      }
    },
  );
});
