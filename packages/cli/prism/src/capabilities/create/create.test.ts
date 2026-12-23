/**
 * `create` behaviour on the example's generators: the dry-run preview, the
 * undo, the input checks, the path jail, the lazy-React discipline and the
 * compiled-binary gate. The MCP plan-first/confirm parity lives in
 * create.mcp.test.ts; the byte-equality goldens in byteEquality.test.ts.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import chalk from "chalk";
import { describe, expect, it } from "vitest";
import { PragmaError } from "../../kernel/error/PragmaError.js";
import {
  executeVerb,
  type MutationFlags,
} from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { createVerbs, isModuleNotFound } from "./create.verb.js";

const JSON_FLAGS: GlobalFlags = { ...TEST_FLAGS, format: "json" };
const YES: MutationFlags = { dryRun: false, undo: false, yes: true };
const DRY: MutationFlags = { dryRun: true, undo: false, yes: false };
const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-run-"));

/** Run a create verb inside `dir` (relative generator paths resolve there). */
async function runIn(
  dir: string,
  params: Record<string, unknown>,
  mutation: MutationFlags = YES,
  noun = "note",
  flags: GlobalFlags = TEST_FLAGS,
) {
  const prev = process.cwd();
  process.chdir(dir);
  try {
    return await executeVerb(
      createVerbs[noun] as unknown as VerbSpec,
      params,
      mutation,
      bootRuntime(flags, dir),
    );
  } finally {
    process.chdir(prev);
  }
}

/** The described-effect rows of a `--format json` dry run. */
const jsonPlan = (stdout: string | undefined): string[] =>
  (JSON.parse(stdout ?? "{}").data as { plan: string[] }).plan;

const walk = (dir: string, base = ""): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name), join(base, e.name))
      : [join(base, e.name)],
  );

const PLAIN = { style: "plain", notePath: "notes/w", title: "Widget" };

describe("create — preview, run and undo", () => {
  it("--dry-run writes nothing and previews effects (no Prompt lines)", async () => {
    const dir = freshCwd();
    const outcome = await runIn(dir, PLAIN, DRY);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain("NOTE.md");
    expect(outcome.stdout).not.toContain("Prompt");
    expect(walk(dir)).toEqual([]);
  });

  it("--dry-run previews through summon's effect formatter, not the raw dump", async () => {
    const dir = freshCwd();
    const outcome = await runIn(dir, PLAIN, DRY);
    expect(outcome.exitCode).toBe(0);
    const stdout = outcome.stdout ?? "";
    // The shared shape: a titled plan, kind-columned rows, the closing line.
    expect(stdout.startsWith("Plan:\n")).toBe(true);
    expect(stdout).toMatch(/[├└]─ Create file {3}notes\/w\/NOTE\.md/);
    expect(stdout).toMatch(/[├└]─ Info {10}/);
    expect(
      stdout.endsWith("\nDry-run complete. No files were modified.\n"),
    ).toBe(true);
    // The noise the filter removes is gone: no internal probes, no debug
    // line, no kernel bullet dump, the directory once.
    expect(stdout).not.toContain("Dry run — planned effects:");
    expect(stdout).not.toContain("Check exists:");
    expect(stdout).not.toContain("Writing the note file");
    expect(stdout.split("\n").filter((l) => l.includes("Create dir"))).toEqual([
      expect.stringMatching(/[├└]─ Create dir {4}notes\/w$/),
    ]);
  });

  it("--dry-run stays ANSI-free when stdout is not a terminal (PROTECTED)", async () => {
    // nx exports FORCE_COLOR to every test task: chalk alone would colour a
    // piped preview the program's own gate leaves plain.
    const dir = freshCwd();
    const level = chalk.level;
    try {
      chalk.level = 3;
      const outcome = await runIn(dir, PLAIN, DRY);
      expect(outcome.exitCode).toBe(0);
      expect(process.stdout.isTTY).not.toBe(true);
      expect(outcome.stdout ?? "").not.toContain("\u001B[");
      expect(outcome.stdout).toContain("Create file");
    } finally {
      chalk.level = level;
    }
  });

  it("--dry-run PLANS the generator's logs instead of performing them", async () => {
    const dir = freshCwd();
    const written: string[] = [];
    const realWrite = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    let outcome: Awaited<ReturnType<typeof executeVerb>>;
    try {
      outcome = await runIn(dir, PLAIN, DRY);
    } finally {
      process.stderr.write = realWrite;
    }
    expect(outcome.exitCode).toBe(0);
    const line = "Writing a plain note: notes/w";
    expect((outcome.stdout ?? "").split(line).length - 1).toBe(1);
    expect(written.join("").includes(line)).toBe(false);
  });

  it("--dry-run reports the bytes the real run writes (post-stamp)", async () => {
    const previewDir = freshCwd();
    const preview = await runIn(previewDir, PLAIN, DRY, "note", JSON_FLAGS);
    expect(preview.exitCode).toBe(0);
    expect(walk(previewDir)).toEqual([]);

    const planned = new Map<string, number>();
    for (const line of jsonPlan(preview.stdout)) {
      const match = /^Write file: (.+) \((\d+) bytes\)$/.exec(line);
      if (match) planned.set(match[1] as string, Number(match[2]));
    }
    expect(planned.size).toBeGreaterThan(0);

    const realDir = freshCwd();
    expect((await runIn(realDir, PLAIN)).exitCode).toBe(0);
    for (const [relative, bytes] of planned) {
      expect({
        file: relative,
        bytes: readFileSync(join(realDir, relative), "utf-8").length,
      }).toEqual({ file: relative, bytes });
    }
    expect(walk(realDir).sort()).toEqual([...planned.keys()].sort());
  });

  it("--undo reverses a run", async () => {
    const dir = freshCwd();
    expect((await runIn(dir, PLAIN)).exitCode).toBe(0);
    expect(existsSync(join(dir, "notes/w/NOTE.md"))).toBe(true);
    const outcome = await runIn(dir, PLAIN, {
      dryRun: false,
      undo: true,
      yes: true,
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toMatch(/Undid \d+ step/);
    expect(existsSync(join(dir, "notes/w/NOTE.md"))).toBe(false);
  });

  it("reports a real run in every output format", async () => {
    const plain = await runIn(freshCwd(), PLAIN);
    expect(plain.stdout).toContain("Created with note/plain v1.0.0.");
    expect(plain.stdout).toContain("  + notes/w/NOTE.md");

    const llm = await runIn(freshCwd(), PLAIN, YES, "note", {
      ...TEST_FLAGS,
      llm: true,
      format: "llm",
    });
    expect(llm.stdout).toContain("# create — note/plain");
    expect(llm.stdout).toContain("- `notes/w/NOTE.md`");

    const json = await runIn(freshCwd(), PLAIN, YES, "note", JSON_FLAGS);
    expect(JSON.parse(json.stdout ?? "{}").data).toMatchObject({
      generator: { name: "note/plain", version: "1.0.0" },
      answers: { notePath: "notes/w", title: "Widget" },
      warnings: [],
    });
  });

  it("rejects an unknown or missing choice with INVALID_INPUT", () => {
    const runtime = {
      ...bootRuntime(TEST_FLAGS, freshCwd()),
      interaction: { isTTY: false, transport: "cli", yes: true },
    } as never;
    expect(() => createVerbs.note?.run({ style: "loud" }, runtime)).toThrow(
      PragmaError,
    );
    expect(() => createVerbs.note?.run({}, runtime)).toThrow(/style/);
  });
});

describe("the path jail (PROTECTED)", () => {
  const cases: Array<[string, string]> = [
    ["a .. escape", "../evil/x"],
    ["an absolute path", "/tmp/evil/x"],
  ];
  for (const [label, value] of cases) {
    it(`rejects ${label} with the validator's line and the workspace hint, before any effect`, async () => {
      const dir = freshCwd();
      await expect(
        runIn(dir, { style: "plain", notePath: value }),
      ).rejects.toMatchObject({
        name: "PragmaError",
        code: "INVALID_INPUT",
        message: expect.stringContaining(`Invalid --note-path "${value}"`),
        recovery: { message: "The path must stay inside the workspace." },
      });
      expect(walk(dir)).toEqual([]);
    });
  }

  it("a NON-escape rejection of the jailed param stays recovery-FREE", async () => {
    // The workspace hint keys on the value's class: a shape complaint about
    // the same param must carry no recovery at all.
    const dir = freshCwd();
    const caught: unknown = await runIn(
      dir,
      { cardPath: "Bad" },
      YES,
      "card",
    ).then(
      () => undefined,
      (cause: unknown) => cause,
    );
    expect(caught, "the shape rejection did not throw").toBeInstanceOf(
      PragmaError,
    );
    const error = caught as PragmaError;
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.message).toContain('Invalid --card-path "Bad"');
    expect(error.recovery).toBeUndefined();
    expect(walk(dir)).toEqual([]);
  });

  it("rejects a symlink that escapes the workspace — the JAIL tier (realpath)", async () => {
    const root = freshCwd();
    const outside = freshCwd();
    // Relative, no `..`: the validator passes it, so the jail's own spelling
    // and recovery prove which tier refused.
    symlinkSync(outside, join(root, "link"));
    await expect(
      runIn(root, { style: "plain", notePath: "link/x" }),
    ).rejects.toMatchObject({
      name: "PragmaError",
      code: "INVALID_INPUT",
      message: 'Invalid notePath "link/x".',
      recovery: { message: "The path resolves outside the workspace." },
    });
    expect(walk(outside)).toEqual([]);
  });

  it("accepts an in-workspace path", async () => {
    const dir = freshCwd();
    mkdirSync(join(dir, "packages"), { recursive: true });
    const outcome = await runIn(dir, {
      style: "plain",
      notePath: "packages/x",
      title: "X",
    });
    expect(outcome.exitCode).toBe(0);
  });
});

describe("lazy-React discipline (PROTECTED)", () => {
  const here = dirname(fileURLToPath(import.meta.url));

  /** Walk the STATIC (relative-only) import graph from an entry .ts file. */
  function staticGraph(entry: string, seen = new Set<string>()): Set<string> {
    if (seen.has(entry) || !existsSync(entry)) return seen;
    seen.add(entry);
    const src = readFileSync(entry, "utf-8");
    const re = /(?:\bfrom\s*|(?:^|\n)\s*import\s*)["']([^"']+)["']/g;
    for (const m of src.matchAll(re)) {
      const spec = m[1];
      if (spec?.startsWith("."))
        staticGraph(
          resolve(dirname(entry), spec.replace(/\.js$/, ".ts")),
          seen,
        );
    }
    return seen;
  }

  it("the capability registry never statically reaches React/Ink or the generators", () => {
    const entry = resolve(here, "../index.ts");
    expect(existsSync(entry)).toBe(true);
    const graph = staticGraph(entry);
    expect([...graph].some((f) => f.endsWith("create/create.verb.ts"))).toBe(
      true,
    );
    // pickGenerator (which loads the distribution's generators) is dynamic-only.
    expect([...graph].some((f) => f.endsWith("create/pickGenerator.ts"))).toBe(
      false,
    );
    const forbidden = [
      "react",
      "react-dom",
      "ink",
      "ink-select-input",
      "ink-text-input",
      "ink-spinner",
      // summon-core is what costs the fast paths once it loads: dropping the
      // `type` from one `import type … from "@canonical/summon-core"` line is
      // a one-word regression nothing else catches.
      "@canonical/summon-core",
    ];
    for (const file of graph) {
      // Type-only imports are erased before runtime, so they load nothing.
      const src = readFileSync(file, "utf-8").replace(
        /\bimport\s+type\b[^;]*;/g,
        "",
      );
      for (const pkg of forbidden) {
        const esc = pkg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        expect(
          new RegExp(`from\\s*["']${esc}["']`).test(src),
          `${file} statically imports ${pkg}`,
        ).toBe(false);
      }
    }
  });

  it("running create --yes never loads React or Ink", async () => {
    await runIn(freshCwd(), PLAIN);
    const isReactPkg = (k: string) =>
      /[\\/](react|react-dom|ink|ink-select-input|ink-text-input|ink-spinner)@\d/.test(
        k,
      ) ||
      /[\\/]node_modules[\\/](react|react-dom|ink|ink-select-input|ink-text-input|ink-spinner)[\\/]/.test(
        k,
      );
    const loaded = Object.keys(require.cache ?? {});
    expect(loaded.filter(isReactPkg)).toEqual([]);
  });
});

describe("compiled-binary create gate", () => {
  it("detects a module-resolution failure but not a genuine runtime error", () => {
    // bun --compile's unresolved-specifier error.
    expect(
      isModuleNotFound({
        name: "ResolveMessage",
        message: "Cannot find module './pickGenerator.js'",
      }),
    ).toBe(true);
    // node ESM's resolution error.
    expect(
      isModuleNotFound(
        Object.assign(new Error("x"), { code: "ERR_MODULE_NOT_FOUND" }),
      ),
    ).toBe(true);
    // A real runtime bug must still propagate.
    expect(
      isModuleNotFound(new TypeError("cannot read properties of undefined")),
    ).toBe(false);
    expect(isModuleNotFound(null)).toBe(false);
    expect(isModuleNotFound("nope")).toBe(false);
  });
});
