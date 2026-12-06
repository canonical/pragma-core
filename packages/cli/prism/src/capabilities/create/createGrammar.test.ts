/**
 * The mounted create grammar over the example's generators: end to end on
 * the test entry (subprocess — the retired-flag error, the unknown-option
 * envelope and the did-you-mean live across the program's error handling,
 * the mount and the projection, so in-process slices would miss their
 * composition), the same tree parsed in process (the mount's own branches),
 * and in-process pins for the dispatchPrepared refusal cell, the mode
 * resolution and the wizard's explicit-answer seed.
 */

import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildOptionInfo,
  missingExplicitFlags,
} from "@canonical/summon-core/projection";
import chalk from "chalk";
import { CommanderError } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BIN_NAME, RECOVERY_CLI_PREFIX } from "../../constants.js";
import { buildProgram } from "../../kernel/project/cli/buildProgram.js";
import { dispatchPrepared } from "../../kernel/project/cli/dispatch.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { runCli } from "../../testing/helpers/runCli.js";
import { CREATE_SURFACE } from "./constants.js";
import { renderCreateHelp } from "./createHelp.js";
import { createModule } from "./index.js";
import {
  explicitLeafAnswers,
  leafVerb,
  resolveCreateMode,
  topicTree,
} from "./mount.js";

// Help styling routes through chalk, which colours whenever the environment
// asks (FORCE_COLOR under a workspace runner, GITHUB_ACTIONS on CI): pin it
// off so the in-process help pages compare as plain text.
chalk.level = 0;

const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-grammar-"));

/** Spawn the test entry non-interactively in a fresh cwd. */
function run(args: readonly string[]): {
  status: number;
  stdout: string;
  stderr: string;
  cwd: string;
} {
  const cwd = freshCwd();
  const result = runCli(args, { cwd });
  return {
    status: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    cwd,
  };
}

/** The one JSON envelope line an envelope-writing run leaves on stderr. */
function envelopeOf(stderr: string): {
  ok: boolean;
  error: {
    code: string;
    message: string;
    suggestions?: string[];
    recovery?: { message: string; cli?: string };
  };
} {
  const line = stderr
    .split("\n")
    .find((candidate) => candidate.startsWith("{"));
  expect(line, `no JSON envelope on stderr:\n${stderr}`).toBeDefined();
  return JSON.parse(line as string);
}

const REFUSAL_HEAD =
  "Refusing to scaffold in a non-interactive run without complete input. " +
  "Pass --yes to accept defaults, --dry-run to preview, or provide every answer as a flag. ";

describe("the mounted create grammar (subprocess)", () => {
  it("bare `create` prints the topic tree and exits 0", () => {
    const { status, stdout } = run(["create"]);
    expect(status).toBe(0);
    expect(stdout).toContain("note plain");
    expect(stdout).toContain("note fancy");
    expect(stdout).toContain("card");
    expect(stdout).toContain(CREATE_SURFACE.card?.description ?? "");
  });

  it("`create --help` prints the same topic tree, exit 0", () => {
    const bare = run(["create"]);
    const help = run(["create", "--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout.trimEnd()).toBe(bare.stdout.trimEnd());
  });

  it("a bare namespace mirrors summon: Commander help on stderr, exit 1", () => {
    const { status, stdout, stderr } = run(["create", "note"]);
    expect(status).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("Usage:");
    expect(stderr).toContain("plain");
    expect(stderr).toContain("fancy");
  });

  it("the retired --style grammar dies loudly, naming the new form", () => {
    const { status, stderr, cwd } = run([
      "create",
      "note",
      "notes/x",
      "--style",
      "plain",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain(
      "error: unknown option '--style' — the style is now a path segment: " +
        `\`${BIN_NAME} create note <plain|fancy> [note-path]\` (create mirrors summon).`,
    );
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("the retired flag stays scoped: `create card --style` is that leaf's OWN flag", () => {
    // Still a refusal — the other answers are missing — but not about this
    // flag: it parsed, so it is absent from the Missing list.
    const { status, stderr } = run(["create", "card", "--style", "bold"]);
    expect(status).toBe(2);
    expect(stderr).not.toContain("unknown option '--style'");
    expect(stderr).not.toContain("the style is now a path segment");
    expect(stderr).toContain("Missing: ");
    expect(/Missing: ([^\n]*)\./.exec(stderr)?.[1]).not.toContain("--style");
  });

  it("the retired flag stops at the terminator: `--style` after `--` is an operand", () => {
    const { status, stderr } = run([
      "create",
      "note",
      "plain",
      "--bogus",
      "--",
      "--style",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain("unknown option '--bogus'");
    expect(stderr).not.toContain("the style is now a path segment");
  });

  it("an excess positional errors with the designed message, exit 2", () => {
    const { status, stderr, cwd } = run([
      "create",
      "note",
      "plain",
      "notes/a",
      "Extra",
      "--yes",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain('error: unexpected argument "Extra"');
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("a sibling segment among the operands earns a did-you-mean", () => {
    const { status, stderr } = run(["create", "note", "plain", "fancy", "X"]);
    expect(status).toBe(2);
    expect(stderr).toContain('error: unexpected argument "X"');
    expect(stderr).toContain(`Did you mean '${BIN_NAME} create note fancy'?`);
  });

  it("an unknown segment beneath a namespace names itself, exit 2", () => {
    const { status, stderr } = run(["create", "note", "loud"]);
    expect(status).toBe(2);
    expect(stderr).toContain("error: unknown command 'loud'");
  });

  it("the unknown-segment error envelopes under --format json — UNKNOWN_VERB, the bare segment in `suggestions`", () => {
    const { status, stderr, cwd } = run([
      "create",
      "note",
      "plian",
      "--format",
      "json",
    ]);
    expect(status).toBe(2);
    const envelope = envelopeOf(stderr);
    expect(envelope.ok).toBe(false);
    expect(envelope.error.code).toBe("UNKNOWN_VERB");
    expect(envelope.error.message).toBe("unknown command 'plian'");
    expect(envelope.error.suggestions).toEqual(["plain"]);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("the excess-positional error envelopes under --format json — INVALID_INPUT, recovery.cli carrying the correction", () => {
    const none = run([
      "create",
      "note",
      "plain",
      "notes/a",
      "Extra",
      "--format",
      "json",
    ]);
    expect(none.status).toBe(2);
    const noneEnvelope = envelopeOf(none.stderr);
    expect(noneEnvelope.error.code).toBe("INVALID_INPUT");
    expect(noneEnvelope.error.message).toBe('unexpected argument "Extra"');
    // No operand matched a segment: both optional fields are omitted.
    expect(noneEnvelope.error.suggestions).toBeUndefined();
    expect(noneEnvelope.error.recovery).toBeUndefined();

    // With a match the correction is structural, never a substitution: the
    // matched operand IS the token the message calls unexpected.
    const matched = run([
      "create",
      "note",
      "plain",
      "notes/a",
      "fancy",
      "--format",
      "json",
    ]);
    const matchedEnvelope = envelopeOf(matched.stderr);
    expect(matchedEnvelope.error.message).toBe('unexpected argument "fancy"');
    expect(matchedEnvelope.error.suggestions).toBeUndefined();
    expect(matchedEnvelope.error.recovery).toEqual({
      message: "Run the corrected invocation.",
      cli: `${RECOVERY_CLI_PREFIX}create note fancy`,
    });

    // `plain fancy X` binds `fancy` as the positional and overflows `X`: the
    // same correction, for a message naming an operand it never mentions.
    const crossed = run([
      "create",
      "note",
      "plain",
      "fancy",
      "X",
      "--format",
      "json",
    ]);
    const crossedEnvelope = envelopeOf(crossed.stderr);
    expect(crossedEnvelope.error.message).toBe('unexpected argument "X"');
    expect(crossedEnvelope.error.suggestions).toBeUndefined();
    expect(crossedEnvelope.error.recovery).toEqual({
      message: "Run the corrected invocation.",
      cli: `${RECOVERY_CLI_PREFIX}create note fancy`,
    });
  });

  it("the excess-positional recovery renders under --format llm through the renderer's own Recovery row", () => {
    const { status, stderr } = run([
      "create",
      "note",
      "plain",
      "notes/a",
      "fancy",
      "--format",
      "llm",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain("## Error: INVALID_INPUT");
    expect(stderr).toContain('unexpected argument "fancy"');
    expect(stderr).toContain(
      `Recovery: Run the corrected invocation. \`${BIN_NAME} create note fancy\``,
    );
    expect(stderr).not.toContain("Suggestions:");
    expect(stderr).not.toContain("Did you mean");
  });

  it("a NAMESPACE match ships no recovery — a bare namespace cannot scaffold", () => {
    // From `card`, the only sibling is the `note` namespace, which exits 1
    // with a help page: a recovery.cli naming it would tell an agent to run
    // a command that scaffolds nothing.
    const { status, stderr, cwd } = run([
      "create",
      "card",
      "menus/brunch",
      "note",
      "--format",
      "json",
    ]);
    expect(status).toBe(2);
    const envelope = envelopeOf(stderr);
    expect(envelope.error.code).toBe("INVALID_INPUT");
    expect(envelope.error.message).toBe('unexpected argument "note"');
    expect(envelope.error.suggestions).toBeUndefined();
    expect(envelope.error.recovery).toBeUndefined();
    expect(readdirSync(cwd)).toEqual([]);

    // The default prose keeps the interrogative navigation hint.
    const prose = run(["create", "card", "menus/brunch", "note"]);
    expect(prose.status).toBe(2);
    expect(prose.stderr).toContain('error: unexpected argument "note"');
    expect(prose.stderr).toContain(`Did you mean '${BIN_NAME} create note'?`);
  });

  it("program-tier usage errors envelope under --format llm too — the unknown option and the retired flag", () => {
    const bogus = run(["create", "card", "--bogus", "--format", "llm"]);
    expect(bogus.status).toBe(2);
    expect(bogus.stderr).toContain("## Error: INVALID_INPUT");
    expect(bogus.stderr).toContain("unknown option '--bogus'");

    const retired = run([
      "create",
      "note",
      "notes/x",
      "--style",
      "plain",
      "--format",
      "llm",
    ]);
    expect(retired.status).toBe(2);
    expect(retired.stderr).toContain("## Error: INVALID_INPUT");
    expect(retired.stderr).toContain("the style is now a path segment");
  });

  it("the unknown-segment error under --format llm carries a Suggestions line", () => {
    const { status, stderr } = run([
      "create",
      "note",
      "plian",
      "--format",
      "llm",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain("## Error: UNKNOWN_VERB");
    expect(stderr).toContain("unknown command 'plian'");
    expect(stderr).toContain("Suggestions: plain");
    expect(stderr).not.toContain("Did you mean");
  });

  it("the program-tier unknown command envelopes under --format llm and json — bare-token suggestions", () => {
    const llm = run(["confg", "--format", "llm"]);
    expect(llm.status).toBe(2);
    expect(llm.stderr).toContain("## Error: UNKNOWN_VERB");
    expect(llm.stderr).toContain('Unknown command "confg".');
    expect(llm.stderr).toContain("Suggestions: config");
    expect(llm.stderr).not.toContain("Did you mean");

    const json = run(["confg", "--format", "json"]);
    expect(json.status).toBe(2);
    const envelope = envelopeOf(json.stderr);
    expect(envelope.error.code).toBe("UNKNOWN_VERB");
    expect(envelope.error.message).toBe('Unknown command "confg".');
    expect(envelope.error.suggestions).toEqual(["config"]);
  });

  it("DEFAULT piped output for both projection usage errors stays the raw prose — full stderr, no envelope", () => {
    const segment = run(["create", "note", "plian"]);
    expect(segment.status).toBe(2);
    expect(segment.stderr).toBe(
      "error: unknown command 'plian'\n" +
        `Did you mean '${BIN_NAME} create note plain'?\n`,
    );
    const excess = run(["create", "note", "plain", "notes/a", "X"]);
    expect(excess.status).toBe(2);
    expect(excess.stderr).toBe('error: unexpected argument "X"\n');
  });

  it("`-v` is an unknown option in the subtree — exit 2, nothing written", () => {
    const { status, stdout, stderr, cwd } = run([
      "create",
      "note",
      "plain",
      "notes/a",
      "-v",
      "--yes",
    ]);
    expect(status).toBe(2);
    expect(stdout).toBe("");
    expect(stderr).toContain("error: unknown option '-v'");
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("the confirm convention is summon's: --no-stamp is accepted, --stamp is not", () => {
    const accepted = run([
      "create",
      "card",
      "menus/brunch",
      "--no-stamp",
      "--dry-run",
    ]);
    expect(accepted.status, accepted.stderr).toBe(0);
    expect(accepted.stdout).toContain("Dry-run complete.");
    expect(readdirSync(accepted.cwd)).toEqual([]);

    const rejected = run([
      "create",
      "card",
      "menus/brunch",
      "--stamp",
      "--dry-run",
    ]);
    expect(rejected.status).toBe(2);
    expect(rejected.stderr).toContain("--stamp");
  });

  it("a bare non-TTY leaf refuses with the shared message, exit 2", () => {
    const { status, stderr, cwd } = run(["create", "note", "fancy"]);
    expect(status).toBe(2);
    expect(stderr).toContain(
      `${REFUSAL_HEAD}Missing: --note-path, --title, --shout.`,
    );
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("the refusal envelopes under --format json — never raw prose on a machine stream", () => {
    const { status, stderr, cwd } = run([
      "create",
      "note",
      "plain",
      "--format",
      "json",
    ]);
    expect(status).toBe(2);
    const envelope = envelopeOf(stderr);
    expect(envelope.ok).toBe(false);
    expect(envelope.error.code).toBe("INVALID_INPUT");
    expect(envelope.error.message).toContain(REFUSAL_HEAD.trim());
    expect(envelope.error.message).toContain("Missing: --note-path");
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("the refusal envelopes under an explicit --format llm — the condensed error form", () => {
    const { status, stderr } = run([
      "create",
      "note",
      "plain",
      "--format",
      "llm",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain("## Error: INVALID_INPUT");
    expect(stderr).toContain(
      "Refusing to scaffold in a non-interactive run without complete input.",
    );
  });

  it("a DEFAULT piped refusal is the bare shared line — no envelope; auto-LLM never reframes it", () => {
    const { status, stderr, cwd } = run(["create", "note", "plain"]);
    expect(status).toBe(2);
    expect(stderr).toBe(`${REFUSAL_HEAD}Missing: --note-path, --title.\n`);
    expect(readdirSync(cwd)).toEqual([]);
  });

  // The refusal's own instruction WORKS on every declared leaf: supply each
  // Missing token back (a valid value where the registered form takes one,
  // the `--no-` confirms bare), add --dry-run, and the leaf must preview
  // cleanly and write nothing.
  const REPLY_VALUES: Record<string, Record<string, string>> = {
    "note/plain": { "--note-path": "notes/replied", "--title": "Replied" },
    "note/fancy": { "--note-path": "notes/replied", "--title": "Replied" },
    card: {
      "--card-path": "menus/replied",
      "--kind": "big",
      "--style": "bold",
      "--tags": "urgent",
    },
  };
  for (const [commandPath, surface] of Object.entries(CREATE_SURFACE)) {
    it(`${commandPath}: the refusal's Missing tokens supplied back (+ --dry-run) preview, exit 0`, () => {
      const path = commandPath.split("/");
      const refusal = run(["create", ...path]);
      expect(refusal.status).toBe(2);
      const missing = /Missing: ([^\n]*)\./.exec(refusal.stderr);
      expect(missing, `no Missing list in:\n${refusal.stderr}`).not.toBeNull();
      const tokens = (missing as RegExpExecArray)[1]?.split(", ") ?? [];
      expect(tokens).toEqual(missingExplicitFlags(surface.prompts, {}));
      expect(tokens.length).toBeGreaterThan(0);
      const takesValue = new Map(
        surface.prompts.map((prompt) => {
          const info = buildOptionInfo(prompt);
          return [info.flags.split(" ")[0], info.flags.includes(" ")] as const;
        }),
      );
      const supplied = tokens.flatMap((token) => {
        if (!takesValue.get(token)) return [token];
        const value = REPLY_VALUES[commandPath]?.[token];
        if (value === undefined) {
          throw new Error(`no reply value for ${token} on ${commandPath}`);
        }
        return [token, value];
      });
      const replied = run(["create", ...path, ...supplied, "--dry-run"]);
      expect(replied.stderr).not.toContain("unknown option");
      expect(replied.status, replied.stderr).toBe(0);
      expect(replied.stdout).toContain("Dry-run complete.");
      expect(readdirSync(replied.cwd)).toEqual([]);
    });
  }

  it("a fully explicit non-TTY leaf runs without --yes", () => {
    const { status, stderr, cwd } = run([
      "create",
      "note",
      "plain",
      "notes/w",
      "--title",
      "Widget",
    ]);
    expect(status, stderr).toBe(0);
    expect(readFileSync(join(cwd, "notes/w/NOTE.md"), "utf-8")).toContain(
      "# Widget",
    );
  });

  it("the invalid-value cell echoes the offending value, exit 2", () => {
    const { status, stderr, cwd } = run(["create", "card", "Bad", "--yes"]);
    expect(status).toBe(2);
    expect(stderr).toContain(
      'Invalid --card-path "Bad": must be two lowercase segments, like menus/brunch',
    );
    expect(readdirSync(cwd)).toEqual([]);
  });
});

/** What one in-process parse of the program wrote, and how it exited. */
interface Parsed {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/**
 * Parse `create …` in process through the mounted tree, as the program
 * builds it: the mount's registration, its help, its usage-error writer and
 * its leaf action all run here, where coverage sees them.
 */
async function parseCreate(
  args: readonly string[],
  cwd: string = freshCwd(),
  flags: GlobalFlags = TEST_FLAGS,
): Promise<Parsed> {
  const projection = createModule?.cliProjection;
  if (projection === undefined) throw new Error("create declares no mount");
  await projection.prepare?.();
  const program = buildProgram(createModule?.verbs ?? [], {
    globalFlags: flags,
    programName: BIN_NAME,
    mounts: new Map([["create", projection]]),
  });
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err.push(String(chunk));
    return true;
  });
  const prev = process.cwd();
  process.chdir(cwd);
  process.exitCode = 0;
  let exitCode: number | undefined;
  try {
    await program.parseAsync(["create", ...args], { from: "user" });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    exitCode = error.exitCode;
  } finally {
    process.chdir(prev);
    vi.restoreAllMocks();
  }
  const code = exitCode ?? Number(process.exitCode ?? 0);
  process.exitCode = 0;
  return { stdout: out.join(""), stderr: err.join(""), exitCode: code };
}

describe("the mounted create grammar (in process)", () => {
  afterEach(() => {
    process.exitCode = 0;
  });

  it("bare `create` writes the topic tree", async () => {
    const parsed = await parseCreate([]);
    expect(parsed.exitCode).toBe(0);
    expect(parsed.stdout).toBe(`${topicTree(BIN_NAME)}\n`);
  });

  it("`create --help` writes the same topic tree, exit 0", async () => {
    const parsed = await parseCreate(["--help"]);
    expect(parsed.exitCode).toBe(0);
    expect(parsed.stdout).toContain(topicTree(BIN_NAME));
  });

  it("a stray topic is an unknown command, exit 2", async () => {
    const parsed = await parseCreate(["menu"]);
    expect(parsed.exitCode).toBe(2);
  });

  it("a leaf's --help is the grouped page in the house style, every flag in one column", async () => {
    const parsed = await parseCreate(["card", "--help"]);
    expect(parsed.exitCode).toBe(0);
    const page = parsed.stdout;
    expect(page).toMatch(/^Usage: /);
    expect(page).toContain("Write a card");
    expect(page).toContain("Global Options");
    expect(page).toContain("--dry-run");
    expect(page).toContain("--help");
    expect(page).toContain("--kind <value>");
    expect(page).toContain("--no-stamp");
    expect(page.endsWith("\n")).toBe(true);
    // One column width across sections: every flag row's description starts
    // at the same offset.
    const offsets = page
      .split("\n")
      .filter((line) => /^\s+--/.test(line))
      .map((line) => /^(\s+\S.*?\s{2,})\S/.exec(line)?.[1]?.length);
    expect(new Set(offsets).size).toBe(1);
  });

  it("a bare namespace writes its help to stderr, exit 1", async () => {
    const parsed = await parseCreate(["note"]);
    expect(parsed.exitCode).toBe(1);
    expect(parsed.stdout).toBe("");
    expect(parsed.stderr).toContain("plain");
  });

  it("an unknown segment keeps the prose by default and envelopes under json", async () => {
    const prose = await parseCreate(["note", "plian"]);
    expect(prose.exitCode).toBe(2);
    expect(prose.stderr).toBe(
      "error: unknown command 'plian'\n" +
        `Did you mean '${BIN_NAME} create note plain'?\n`,
    );
    const json = await parseCreate(["note", "plian"], freshCwd(), {
      ...TEST_FLAGS,
      format: "json",
    });
    expect(json.exitCode).toBe(2);
    expect(envelopeOf(json.stderr).error).toMatchObject({
      code: "UNKNOWN_VERB",
      suggestions: ["plain"],
    });
  });

  it("an excess positional carries a recovery only toward a runnable leaf", async () => {
    const json = { ...TEST_FLAGS, format: "json" as const };
    const leaf = await parseCreate(
      ["note", "plain", "notes/a", "fancy"],
      freshCwd(),
      json,
    );
    expect(leaf.exitCode).toBe(2);
    expect(envelopeOf(leaf.stderr).error.recovery).toEqual({
      message: "Run the corrected invocation.",
      cli: `${BIN_NAME} create note fancy`,
    });
    const namespace = await parseCreate(
      ["card", "menus/brunch", "note"],
      freshCwd(),
      json,
    );
    expect(namespace.exitCode).toBe(2);
    expect(envelopeOf(namespace.stderr).error.recovery).toBeUndefined();
  });

  it("a refused answer is refused with the binding's own message, before anything runs", async () => {
    const cwd = freshCwd();
    const parsed = await parseCreate(
      ["note", "plain", "notes/a", "--shout", "--yes"],
      cwd,
    );
    expect(parsed.exitCode).toBe(2);
    expect(parsed.stderr).toBe(
      "A plain note cannot shout. The --shout option is fancy-only.\n",
    );
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("a bare non-TTY leaf refuses with the shared line, and envelopes under json", async () => {
    const prose = await parseCreate(["note", "plain"]);
    expect(prose.exitCode).toBe(2);
    expect(prose.stderr).toBe(
      `${REFUSAL_HEAD}Missing: --note-path, --title.\n`,
    );
    const json = await parseCreate(["note", "plain"], freshCwd(), {
      ...TEST_FLAGS,
      format: "json",
    });
    expect(json.exitCode).toBe(2);
    expect(envelopeOf(json.stderr).error.code).toBe("INVALID_INPUT");
  });

  it("--yes runs the leaf through dispatchPrepared and writes the tree", async () => {
    const cwd = freshCwd();
    const parsed = await parseCreate(
      ["note", "fancy", "notes/a", "--title", "Hi", "--shout", "--yes"],
      cwd,
    );
    expect(parsed.exitCode, parsed.stderr).toBe(0);
    expect(readFileSync(join(cwd, "notes/a/NOTE.md"), "utf-8")).toContain(
      "# HI\n\n*fancy*\n",
    );
  });

  it("--dry-run previews the leaf and writes nothing", async () => {
    const cwd = freshCwd();
    const parsed = await parseCreate(
      ["card", "menus/brunch", "--kind", "big", "--dry-run"],
      cwd,
    );
    expect(parsed.exitCode, parsed.stderr).toBe(0);
    expect(parsed.stdout).toContain("cards/big/menus/brunch.card");
    expect(parsed.stdout).toContain("Dry-run complete.");
    expect(readdirSync(cwd)).toEqual([]);
  });

  it("an invalid explicit answer is the validator's line, exit 2", async () => {
    const parsed = await parseCreate(["card", "Bad", "--yes"]);
    expect(parsed.exitCode).toBe(2);
    expect(parsed.stderr).toContain('Invalid --card-path "Bad"');
  });
});

describe("the leaf help renderer", () => {
  it("suffixes a row's default with the shared renderer's spelling", () => {
    const page = renderCreateHelp(
      "recipes create card [card-path] [options]",
      "",
      new Map([
        [
          "Generator Options",
          [
            {
              flags: "--kind <value>",
              description: "Kind?",
              defaultValue: "small",
            },
          ],
        ],
      ]) as never,
      [],
    );
    expect(page).toContain('--kind <value>  Kind? (default: "small")');
    // No description: the usage line runs straight into the first section.
    expect(page).not.toContain("\n\n\n");
  });
});

describe("the refusal cell through dispatchPrepared (in process)", () => {
  afterEach(() => {
    process.exitCode = 0;
    vi.restoreAllMocks();
  });

  it("runCreate re-derives refuse and the kernel renders it, exit 2", async () => {
    const stderr = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    await dispatchPrepared(
      leafVerb("note/plain"),
      {},
      { dryRun: false, undo: false, yes: false },
      TEST_FLAGS,
    );
    const written = stderr.mock.calls.map((call) => String(call[0])).join("");
    expect(written).toContain("Refusing to scaffold in a non-interactive run");
    expect(written).toContain("Missing: --note-path");
    expect(process.exitCode).toBe(2);
  });
});

describe("the mount's mode resolution — TTY driven through the seam", () => {
  // No suite can hand a subprocess a real TTY, so the rows that depend on
  // isTTY: true are pinned here, through the exported resolver the action
  // itself calls (with canPrompt()).
  const prompts = CREATE_SURFACE["note/fancy"]?.prompts ?? [];
  const flags = (dryRun: boolean, undo: boolean, yes: boolean) => ({
    dryRun,
    undo,
    yes,
  });

  it("TTY --dry-run resolves batch-dry-run — never an interactive preview", () => {
    expect(
      resolveCreateMode(prompts, {}, flags(true, false, false), true),
    ).toBe("batch-dry-run");
  });

  it("TTY --undo resolves batch-undo — never a prompting wizard", () => {
    expect(
      resolveCreateMode(prompts, {}, flags(false, true, false), true),
    ).toBe("batch-undo");
  });

  it("TTY --dry-run outranks --undo (the shared precedence)", () => {
    expect(resolveCreateMode(prompts, {}, flags(true, true, false), true)).toBe(
      "batch-dry-run",
    );
  });

  it("a bare TTY leaf resolves wizard; the same input without a TTY refuses", () => {
    expect(
      resolveCreateMode(prompts, {}, flags(false, false, false), true),
    ).toBe("wizard");
    expect(
      resolveCreateMode(prompts, {}, flags(false, false, false), false),
    ).toBe("refuse");
  });
});

describe("the wizard's seed — explicit answers only", () => {
  const prompts = CREATE_SURFACE.card?.prompts ?? [];

  it("extracts ONLY explicit answers (defaults never leak into the seed)", () => {
    expect(
      explicitLeafAnswers(prompts, undefined, { stamp: false, dryRun: false }),
    ).toEqual({ stamp: false });
    // A confirm equal to its default is not explicit (Commander reports an
    // untouched --no- flag as true).
    expect(explicitLeafAnswers(prompts, undefined, { stamp: true })).toEqual(
      {},
    );
  });

  it("the positional lands under its prompt name", () => {
    expect(explicitLeafAnswers(prompts, "menus/brunch", {})).toEqual({
      cardPath: "menus/brunch",
    });
  });

  it("the topic tree lists every declared path with its description", () => {
    const tree = topicTree(BIN_NAME);
    for (const [commandPath, surface] of Object.entries(CREATE_SURFACE)) {
      expect(tree).toContain(commandPath.split("/").join(" "));
      expect(tree).toContain(surface.description);
    }
  });
});

describe("the refusal's Missing tokens are REGISTERED flags — every declared leaf", () => {
  // A default-true confirm registers only `--no-<kebab>`, so the Missing
  // list must name that form, or following the refusal's own instruction
  // exits 2.
  for (const [commandPath, surface] of Object.entries(CREATE_SURFACE)) {
    it(`${commandPath}: missingExplicitFlags({}) names only buildOptionInfo's registered long forms`, () => {
      const registered = surface.prompts.map(
        (prompt) => buildOptionInfo(prompt).flags.split(" ")[0],
      );
      const missing = missingExplicitFlags(surface.prompts, {});
      expect(missing.length).toBeGreaterThan(0);
      for (const token of missing) {
        expect(registered).toContain(token);
      }
    });
  }
});
