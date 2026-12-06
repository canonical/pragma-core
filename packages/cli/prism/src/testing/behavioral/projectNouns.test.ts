/**
 * A project's own nouns, end to end through a distribution with none of its
 * own. Help and completion read what the last command that evaluated the
 * project's config recorded, and never run the config themselves; dispatch
 * always evaluates it, so an edit (even in a file the config imports) takes
 * effect on the next command and help catches up after it. A project noun
 * never replaces a built-in command.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const entry = fileURLToPath(
  new URL("../fixtures/minimal/entry.ts", import.meta.url),
);

const home = mkdtempSync(join(tmpdir(), "project-nouns-cli-"));
const env = {
  ...process.env,
  HOME: home,
  XDG_CONFIG_HOME: join(home, "config"),
  XDG_DATA_HOME: join(home, "data"),
  XDG_STATE_HOME: join(home, "state"),
  XDG_CACHE_HOME: join(home, "cache"),
  NO_COLOR: "1",
  npm_config_registry: "http://127.0.0.1:9",
};

/** A story for `noun`, tier-scoped when asked. */
const story = (noun: string, tiered = false) => ({
  noun,
  description: `List ${noun}s.`,
  ...(tiered
    ? {
        tierScope: {
          type: "ex:Region",
          via: "ex:region",
          by: "ex:regionName",
          base: "ex:world",
        },
      }
    : {}),
  list: {
    query: "SELECT ?uri ?name WHERE { ?uri a ex:Thing ; ex:name ?name }",
    columns: [{ field: "uri" }, { field: "name" }],
  },
});

/** A project whose `bare.config.ts` holds `body`. */
const project = (body: string): string => {
  const cwd = mkdtempSync(join(home, "project-"));
  writeFileSync(join(cwd, ".git"), "");
  writeFileSync(join(cwd, "bare.config.ts"), body);
  return cwd;
};

const declaring = (...stories: object[]) =>
  project(`export default ${JSON.stringify({ stories })};\n`);

const run = (cwd: string, ...args: string[]) =>
  spawnSync("bun", [entry, ...args], {
    cwd,
    env,
    encoding: "utf-8",
    timeout: 30_000,
  });

const complete = (cwd: string, word: string): string[] =>
  run(cwd, "__complete", "--", word).stdout.split("\n").filter(Boolean);

describe("a project's own nouns (PROTECTED)", () => {
  it("help and completion never run the config; a command that runs does", () => {
    const marker = join(home, `ran-${Date.now()}`);
    const cwd = project(
      `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport default {};\n`,
    );
    for (const args of [
      [],
      ["--help"],
      ["config", "--help"],
      ["__complete", "--", "co"],
    ]) {
      expect(run(cwd, ...args).status, args.join(" ")).toBe(0);
      expect(existsSync(marker), args.join(" ")).toBe(false);
    }
    expect(run(cwd, "config", "show").status).toBe(0);
    expect(existsSync(marker)).toBe(true);
  });

  it("appear in help and completion after the first command that runs", () => {
    const cwd = declaring(story("herb"));
    const first = run(cwd);
    expect(first.status).toBe(0);
    expect(first.stdout).not.toMatch(/\bherb\b/);
    expect(first.stderr).toContain(
      "This project's own commands appear after the first command run in this project.",
    );
    expect(complete(cwd, "he")).not.toContain("herb");
    // A noun's own help page carries no project hint.
    expect(run(cwd, "config", "--help").stderr).not.toContain("appear after");

    expect(run(cwd, "config", "show").status).toBe(0);
    const front = run(cwd);
    expect(front.stdout).toMatch(/\bherb\b/);
    expect(front.stderr).not.toContain("appear after");
    expect(run(cwd, "herb", "--help").stdout).toMatch(/list\s+List herbs\./);
    expect(complete(cwd, "he")).toContain("herb");
  });

  it("dispatch takes a renamed noun at once, from a file the config imports", () => {
    const cwd = project(
      'import { stories } from "./stories.ts";\nexport default { stories };\n',
    );
    const write = (noun: string) =>
      writeFileSync(
        join(cwd, "stories.ts"),
        `export const stories = ${JSON.stringify([story(noun)])};\n`,
      );
    write("herb");
    // No store is built: a known noun fails on the store (3), an unknown one
    // on the grammar (2).
    expect(run(cwd, "herb", "list").status).toBe(3);
    write("spice");
    expect(run(cwd, "spice", "list").status).toBe(3);
    expect(run(cwd, "herb", "list").status).toBe(2);
    // An unknown word in a project names the cache bypass.
    expect(run(cwd, "herb", "list").stderr).toContain(
      "PRISM_NO_CONFIG_CACHE=1",
    );
    // Help and completion caught up on that run.
    expect(complete(cwd, "sp")).toContain("spice");
    expect(complete(cwd, "he")).not.toContain("herb");
  });

  it("never replace a built-in command, and say so on a command that runs", () => {
    const cwd = declaring(story("config"), story("herb"));
    const get = run(cwd, "config", "get", "channel");
    expect(get.status).toBe(0);
    expect(get.stdout.trim()).toBe("normal");
    expect(get.stderr).toContain(
      'the project noun "config" is skipped: it would replace the built-in command "config".',
    );
    expect(
      complete(cwd, "co").filter((word) => word === "config"),
    ).toHaveLength(1);
    expect(run(cwd, "config", "--help").stdout).toMatch(
      /show\s+Show the resolved config/,
    );
  });

  it("make tier a setting when one is tier-scoped, on the first command", () => {
    expect(
      run(declaring(story("herb", true)), "config", "set", "tier", "world")
        .status,
    ).toBe(0);
    expect(
      run(declaring(story("herb")), "config", "set", "tier", "world").status,
    ).not.toBe(0);
  });

  it("are forgotten when the config stops loading; help still works", () => {
    const cwd = declaring(story("herb"));
    expect(run(cwd, "config", "show").status).toBe(0);
    expect(complete(cwd, "he")).toContain("herb");
    writeFileSync(
      join(cwd, "bare.config.ts"),
      "export default { stories: [ ;\n",
    );
    expect(run(cwd, "config", "show").status).not.toBe(0);
    expect(complete(cwd, "he")).not.toContain("herb");
    expect(run(cwd).status).toBe(0);
    rmSync(cwd, { recursive: true, force: true });
  });
});
