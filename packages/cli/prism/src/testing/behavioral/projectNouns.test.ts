/**
 * A project's own nouns, end to end through a distribution with none of its
 * own: listed by help and the front door, offered by completion, and — when a
 * project noun is tier-scoped — making `tier` a setting. A config that fails
 * to load leaves help working and says why the project's commands are absent.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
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

/** A herb story, tier-scoped when asked. */
const herb = (tiered: boolean) => ({
  noun: "herb",
  description: "List herbs.",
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
    query: "SELECT ?uri ?name WHERE { ?uri a ex:Herb ; ex:name ?name }",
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

const run = (cwd: string, ...args: string[]) =>
  spawnSync("bun", [entry, ...args], {
    cwd,
    env,
    encoding: "utf-8",
    timeout: 30_000,
  });

const declaring = (tiered: boolean) =>
  project(`export default ${JSON.stringify({ stories: [herb(tiered)] })};\n`);

describe("a project's own nouns (PROTECTED)", () => {
  it("are listed by the front door and by --help, cold and warm", () => {
    const cwd = declaring(false);
    for (const pass of ["cold", "warm"]) {
      const front = run(cwd);
      expect(front.status, pass).toBe(0);
      expect(front.stdout, pass).toMatch(/\bherb\b/);
      const help = run(cwd, "herb", "--help");
      expect(help.status, pass).toBe(0);
      expect(help.stdout, pass).toMatch(/list\s+List herbs\./);
    }
  });

  it("are offered by completion", () => {
    const result = run(declaring(false), "__complete", "--", "he");
    expect(result.stdout.split("\n")).toContain("herb");
  });

  it("make tier a setting when one is tier-scoped", () => {
    expect(run(declaring(true), "config", "set", "tier", "world").status).toBe(
      0,
    );
    const untiered = run(declaring(false), "config", "set", "tier", "world");
    expect(untiered.status).not.toBe(0);
  });

  it("leave help working, and say why, when the config does not load", () => {
    const cwd = project("export default { stories: [ ;\n");
    const front = run(cwd);
    expect(front.status).toBe(0);
    expect(front.stdout).toContain("Usage");
    expect(front.stderr).toMatch(
      /This project's own commands are not listed: Cannot load project config/,
    );
    const help = run(cwd, "config", "--help");
    expect(help.status).toBe(0);
    expect(help.stderr).toMatch(/own commands are not listed/);
  });
});
