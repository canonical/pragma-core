/**
 * PROTECTED — the cross-CLI conformance matrix on the example's generators:
 * for every declared leaf, THREE producers make the same tree from the same
 * answers, byte for byte —
 *
 *   (1) the program's `create <path…>`, run as the example distribution,
 *   (2) the REAL summon bin (`summon <path…>`, served the same generators
 *       through `--generators`), and
 *   (3) the conformance REFERENCE (`produceReference` — summon-core `execute`
 *       with `autoPrompt` and the shared stamp).
 *
 * Each producer's argv derives from the SAME answers via `flagizeAnswers`, so
 * the vectors are identical modulo the leading `create`. Help parity is
 * asserted over the parity set (prompt-derived flags ∪ the mutation trio) and
 * the generator-option sections' STRUCTURE; the refusal, the usage errors and
 * the validator are asserted on both bins' bytes.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOptionInfo } from "@canonical/summon-core/projection";
import {
  diffTrees,
  flagizeAnswers,
  formatTreeDiff,
  isIdentical,
  produceReference,
  snapshotTree,
  type TreeSnapshot,
} from "@canonical/summon-core/testing";
import { describe, expect, it } from "vitest";
import { BIN_NAME } from "../../constants.js";
import { runCli } from "../../testing/helpers/runCli.js";
import { CREATE_BINDINGS } from "./constants.js";
import { pickGenerator } from "./pickGenerator.js";

const summonBin = fileURLToPath(
  new URL("../../../../summon/src/bin.tsx", import.meta.url),
);
const exampleGeneratorsModule = new URL(
  "../../testing/fixtures/example/generators.ts",
  import.meta.url,
).href;

const freshCwd = (prefix: string): string =>
  mkdtempSync(join(tmpdir(), prefix));

/**
 * A one-file barrel package the summon bin discovers via `--generators`: it
 * re-exports the example's generators, so the summon producer runs the same
 * generator code the program loads.
 */
function writeGeneratorFixture(): string {
  const dir = freshCwd("crosscli-generators-");
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "summon-crosscli-fixture", main: "index.js" }),
  );
  writeFileSync(
    join(dir, "index.js"),
    `const { loadExampleGenerators } = await import(${JSON.stringify(exampleGeneratorsModule)});
export const generators = await loadExampleGenerators();
`,
  );
  return dir;
}

const generatorsDir = writeGeneratorFixture();

/** One bin's run: exit status and both streams. */
interface Spawned {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Run the program's `create …` in `cwd`. */
function prism(args: readonly string[], cwd: string): Spawned {
  const result = runCli(["create", ...args], { cwd });
  return {
    status: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

/** Run the summon bin over the example's generators in `cwd`. */
function summon(args: readonly string[], cwd: string): Spawned {
  // Colour off, as the program's runs: help pages are parsed as plain bytes.
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  delete env.FORCE_COLOR;
  const result = spawnSync(
    "bun",
    [summonBin, "--generators", generatorsDir, ...args],
    { cwd, encoding: "utf-8", input: "", env },
  );
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

/** Every `--flag` token of a help page (dedup, sorted). */
function flagTokens(help: string): string[] {
  return [
    ...new Set([...help.matchAll(/--[a-z][a-z-]*/g)].map((m) => m[0])),
  ].sort();
}

/** One help section: its heading and its `[flags, description]` rows. */
interface HelpSection {
  readonly heading: string;
  readonly rows: readonly (readonly [flags: string, description: string])[];
}

/**
 * The STRUCTURE of a help page's generator-option sections: every section
 * below the host's standard-flag block, as heading + rows, with each
 * renderer's presentation (heading colon, column padding) collapsed — the
 * library decides structure, each host its presentation.
 */
function generatorStructure(help: string): HelpSection[] {
  const sections = help
    .split(/\n{2,}/)
    .map((block) => block.split("\n").filter((line) => line !== ""))
    .filter(
      (block) => block.length > 1 && !(block[0] as string).startsWith("  "),
    )
    .map((block) => ({
      heading: (block[0] as string).replace(/:$/, ""),
      rows: block.slice(1).map((row): [string, string] => {
        const match = row.match(/^\s+(.+?)(?:\s{2,}(.*))?$/);
        return [match?.[1] ?? row.trim(), match?.[2] ?? ""];
      }),
    }));
  const globalAt = sections.findIndex((s) => s.heading === "Global Options");
  return sections.slice(globalAt + 1);
}

/** Each host's declared standard extras, outside the projection by design. */
const SUMMON_EXTRAS = new Set([
  "--dry-run",
  "--undo",
  "--yes",
  "--verbose",
  "--show-files",
  "--no-preview",
  "--no-generated-stamp",
  "--llm",
  "--format",
  "--help",
]);
const PRISM_EXTRAS = new Set(["--dry-run", "--undo", "--yes", "--help"]);
const TRIO = ["--dry-run", "--undo", "--yes"];

/** The answers each leaf is produced from — every prompt shape exercised. */
const FIXTURES: ReadonlyArray<{
  readonly path: string;
  readonly answers: Record<string, unknown>;
}> = [
  { path: "note/plain", answers: { notePath: "notes/a", title: "Plain" } },
  {
    path: "note/fancy",
    answers: { notePath: "notes/b", title: "Loud", shout: true, exclaim: true },
  },
  {
    path: "card",
    answers: {
      cardPath: "menus/brunch",
      kind: "big",
      style: "bold",
      tags: ["urgent", "later"],
      stamp: false,
    },
  },
];

const DECLARED = CREATE_BINDINGS.flatMap((binding) => binding.paths);

describe("cross-CLI conformance matrix on the example's generators (PROTECTED)", () => {
  it("every declared leaf is driven by a fixture", () => {
    expect(FIXTURES.map((fixture) => fixture.path).sort()).toEqual(
      [...DECLARED].sort(),
    );
  });

  it("the card leaf's help is grouped in both bins", () => {
    const ours = prism(["card", "--help"], freshCwd("crosscli-help-"));
    const theirs = summon(["card", "--help"], freshCwd("crosscli-help-"));
    for (const page of [ours.stdout, theirs.stdout + theirs.stderr]) {
      expect(page).toContain("Global Options");
      expect(page).toMatch(/^Looks:?$/m);
    }
  }, 60_000);

  for (const fixture of FIXTURES) {
    it(`${fixture.path}: summon bin ≡ the program ≡ the reference`, async () => {
      const generator = await pickGenerator(fixture.path);
      const args = [
        ...fixture.path.split("/"),
        ...flagizeAnswers(generator.prompts, fixture.answers),
        "--yes",
      ];
      const produce = (
        run: (args: readonly string[], cwd: string) => Spawned,
      ): TreeSnapshot => {
        const cwd = freshCwd("crosscli-tree-");
        const result = run(args, cwd);
        expect(result.status, result.stderr).toBe(0);
        return snapshotTree(cwd);
      };
      const ours = produce(prism);
      const theirs = produce(summon);
      const reference = await produceReference({
        generator,
        answers: fixture.answers,
        cwd: freshCwd("crosscli-reference-"),
      });

      expect(ours.size).toBeGreaterThan(0);
      const oursVsTheirs = diffTrees(ours, theirs);
      expect(
        isIdentical(oursVsTheirs),
        formatTreeDiff(oursVsTheirs, BIN_NAME, "summon bin"),
      ).toBe(true);
      const oursVsReference = diffTrees(ours, reference);
      expect(
        isIdentical(oursVsReference),
        formatTreeDiff(oursVsReference, BIN_NAME, "the reference"),
      ).toBe(true);
    }, 60_000);
  }

  for (const commandPath of DECLARED) {
    it(`${commandPath}: help/flag parity over the parity set + structurally equal generator sections`, async () => {
      const path = commandPath.split("/");
      const ours = prism([...path, "--help"], freshCwd("crosscli-help-"));
      const theirs = summon([...path, "--help"], freshCwd("crosscli-help-"));
      expect(ours.status).toBe(0);
      expect(theirs.status).toBe(0);
      const oursHelp = ours.stdout + ours.stderr;
      const theirsHelp = theirs.stdout + theirs.stderr;

      const expected = (await pickGenerator(commandPath)).prompts
        .map((prompt) => buildOptionInfo(prompt).flags.split(" ")[0] as string)
        .sort();
      expect(flagTokens(oursHelp).filter((f) => !PRISM_EXTRAS.has(f))).toEqual(
        expected,
      );
      expect(
        flagTokens(theirsHelp).filter((f) => !SUMMON_EXTRAS.has(f)),
      ).toEqual(expected);
      for (const flag of TRIO) {
        expect(flagTokens(oursHelp)).toContain(flag);
        expect(flagTokens(theirsHelp)).toContain(flag);
      }

      const structure = generatorStructure(oursHelp);
      expect(structure.length).toBeGreaterThan(0);
      if (theirsHelp.includes("Global Options")) {
        // A grouped leaf: summon takes the grouped page too, so the groups,
        // their rows, order and defaults agree section for section.
        expect(structure).toEqual(generatorStructure(theirsHelp));
      } else {
        // An ungrouped leaf keeps Commander's single list in summon, while
        // the program always renders its grouped page: the prompt rows still
        // agree, in order, inside summon's list.
        const rows = structure.flatMap((section) => section.rows);
        const flags = new Set(rows.map(([flag]) => flag));
        expect(
          generatorStructure(theirsHelp)
            .flatMap((section) => section.rows)
            .filter(([flag]) => flags.has(flag)),
        ).toEqual(rows);
      }
    }, 60_000);
  }

  for (const commandPath of DECLARED) {
    it(`${commandPath}: both bins refuse a bare non-TTY leaf with the same full stderr, exit 2`, () => {
      const path = commandPath.split("/");
      const ours = prism(path, freshCwd("crosscli-refuse-"));
      const theirs = summon(path, freshCwd("crosscli-refuse-"));
      expect(ours.status).toBe(2);
      expect(theirs.status).toBe(2);
      expect(ours.stderr.startsWith("Refusing to scaffold")).toBe(true);
      expect(ours.stderr).toContain("Missing: --");
      expect(ours.stderr).toBe(theirs.stderr);
    }, 60_000);
  }

  const invalidValueLine = (stderr: string): string | undefined =>
    stderr.split("\n").find((line) => line.startsWith("Invalid --"));

  it("card: an invalid explicit answer under --yes refuses in both bins with the same line, exit 2, nothing written", () => {
    const args = ["card", "Bad", "--yes"];
    const oursCwd = freshCwd("crosscli-invalid-");
    const ours = prism(args, oursCwd);
    expect(ours.status).toBe(2);
    expect(ours.stderr).toContain("INVALID_INPUT");
    const line = invalidValueLine(ours.stderr);
    expect(line).toContain('Invalid --card-path "Bad"');
    expect(readdirSync(oursCwd)).toEqual([]);

    const theirsCwd = freshCwd("crosscli-invalid-");
    const theirs = summon(args, theirsCwd);
    expect(theirs.status).toBe(2);
    expect(theirs.stderr).toBe(`${line}\n`);
    expect(readdirSync(theirsCwd)).toEqual([]);
  }, 60_000);

  it("note/plain: a ../ escape fails the shared validator in both bins — exit 2, nothing written outside", () => {
    const args = ["note", "plain", "../outside/n", "--title", "X", "--yes"];
    const run = (bin: typeof prism) => {
      const base = freshCwd("crosscli-escape-");
      mkdirSync(join(base, "inner"));
      const result = bin(args, join(base, "inner"));
      expect(result.status).toBe(2);
      expect(readdirSync(base)).toEqual(["inner"]);
      expect(readdirSync(join(base, "inner"))).toEqual([]);
      return result;
    };
    const line = invalidValueLine(run(prism).stderr);
    expect(line).toContain('Invalid --note-path "../outside/n"');
    expect(run(summon).stderr).toBe(`${line}\n`);
  }, 60_000);

  it("note/plain: an absolute path fails the shared validator in both bins — exit 2, target never created", () => {
    const target = join(freshCwd("crosscli-escape-abs-"), "abs-note");
    const args = ["note", "plain", target, "--title", "X", "--yes"];
    const ours = prism(args, freshCwd("crosscli-escape-"));
    expect(ours.status).toBe(2);
    const line = invalidValueLine(ours.stderr);
    expect(line).toContain(`Invalid --note-path "${target}"`);
    expect(existsSync(target)).toBe(false);
    const theirs = summon(args, freshCwd("crosscli-escape-"));
    expect(theirs.status).toBe(2);
    expect(theirs.stderr).toBe(`${line}\n`);
    expect(existsSync(target)).toBe(false);
  }, 60_000);

  // The refuse row WINS over invalid input: an invalid explicit answer in an
  // INCOMPLETE set, non-TTY, no mode flag, must refuse — not validate first.
  // One vector per invalid-value class: a `validate` rejection and a value
  // outside a select's choices.
  const refuseRowVectors: ReadonlyArray<{
    name: string;
    args: readonly string[];
  }> = [
    { name: "card (validate class)", args: ["card", "Bad"] },
    { name: "card (select class)", args: ["card", "--kind", "huge"] },
  ];
  for (const vector of refuseRowVectors) {
    it(`${vector.name}: an invalid explicit answer with INCOMPLETE input refuses — full stderr byte-identical, exit 2`, () => {
      const oursCwd = freshCwd("crosscli-refuse-");
      const theirsCwd = freshCwd("crosscli-refuse-");
      const ours = prism(vector.args, oursCwd);
      const theirs = summon(vector.args, theirsCwd);
      expect(ours.status).toBe(2);
      expect(theirs.status).toBe(2);
      expect(ours.stderr.startsWith("Refusing to scaffold")).toBe(true);
      expect(ours.stderr).not.toContain("Invalid --");
      expect(ours.stderr).toBe(theirs.stderr);
      expect(readdirSync(oursCwd)).toEqual([]);
      expect(readdirSync(theirsCwd)).toEqual([]);
    }, 60_000);
  }

  it("note/plain: an unknown option exits 2 in BOTH bins with the same error line", () => {
    const args = ["note", "plain", "notes/a", "--bogus"];
    const ours = prism(args, freshCwd("crosscli-unknown-"));
    const theirs = summon(args, freshCwd("crosscli-unknown-"));
    expect(ours.status).toBe(2);
    expect(theirs.status).toBe(2);
    const line = "error: unknown option '--bogus'";
    expect(ours.stderr.split("\n")[0]).toBe(line);
    expect(theirs.stderr.split("\n")[0]).toBe(line);
  }, 60_000);

  it("note plian: the unknown-segment error carries the SHARED did-you-mean in both bins, exit 2", () => {
    const ours = prism(["note", "plian"], freshCwd("crosscli-unknown-"));
    const theirs = summon(["note", "plian"], freshCwd("crosscli-unknown-"));
    expect(ours.status).toBe(2);
    expect(theirs.status).toBe(2);
    expect(ours.stderr).toBe(
      "error: unknown command 'plian'\n" +
        `Did you mean '${BIN_NAME} create note plain'?\n`,
    );
    expect(theirs.stderr).toBe(
      "error: unknown command 'plian'\n" +
        "Did you mean 'summon note plain'?\n",
    );
  }, 60_000);
});
