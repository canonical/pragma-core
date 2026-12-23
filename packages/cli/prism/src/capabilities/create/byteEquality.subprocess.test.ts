/**
 * PROTECTED — the cross-process guard: the command line's `create … --yes`,
 * run in its own process, equals byte for byte an independently launched
 * summon-core `execute` process over the same generator (the summon bin's
 * core path). Two separate processes catch a stamp, version or path
 * divergence an in-process test could mask.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../../testing/helpers/runCli.js";

/** The modules the spawned script loads, resolved here. */
const setupDistribution = new URL(
  "../../testing/setupDistribution.ts",
  import.meta.url,
).href;
const pickGeneratorModule = new URL("./pickGenerator.ts", import.meta.url).href;
const summonCore = import.meta.resolve("@canonical/summon-core");

const freshCwd = (): string => mkdtempSync(join(tmpdir(), "create-xbin-"));

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string, base: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const rel = base ? `${base}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(d, entry.name), rel);
      else out.set(rel, readFileSync(join(d, entry.name), "utf-8"));
    }
  };
  walk(dir, "");
  return out;
}

describe("cross-process byte-equality (PROTECTED)", () => {
  it("`create note fancy … --yes` ≡ summon-core execute across two processes", () => {
    // (1) The command line, in its own process.
    const cliDir = freshCwd();
    const result = runCli(
      [
        "create",
        "note",
        "fancy",
        "notes/loud",
        "--title",
        "Hey",
        "--shout",
        "--exclaim",
        "--yes",
      ],
      { cwd: cliDir },
    );
    expect(result.exitCode, result.stderr).toBe(0);

    // (2) A separate summon-core execute process.
    const summonDir = freshCwd();
    const script = join(freshCwd(), "produce.mjs");
    writeFileSync(
      script,
      `
import ${JSON.stringify(setupDistribution)};
const { pickGenerator } = await import(${JSON.stringify(pickGeneratorModule)});
const { execute, autoPrompt, runGeneratorTask, createGeneratorStamp, createStampOnEffectStart } = await import(${JSON.stringify(summonCore)});
const answers = { notePath: "notes/loud", title: "Hey", shout: true, exclaim: true };
const gen = await pickGenerator("note/fancy");
await runGeneratorTask(execute(gen, { prompt: autoPrompt(answers), params: answers }), {
  cwd: process.argv[2],
  promptHandler: autoPrompt(answers),
  onEffectStart: createStampOnEffectStart(createGeneratorStamp(gen)),
  onLog: () => {},
});
`,
    );
    execFileSync("bun", [script, summonDir], { stdio: "pipe" });

    const a = snapshot(cliDir);
    const b = snapshot(summonDir);
    expect(a.size).toBeGreaterThan(0);
    expect([...a.keys()].sort()).toEqual([...b.keys()].sort());
    for (const [path, content] of a) {
      expect(b.get(path), `content of ${path}`).toBe(content);
    }
  }, 60_000);
});
