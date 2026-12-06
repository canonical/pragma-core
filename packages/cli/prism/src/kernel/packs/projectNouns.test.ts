/**
 * A project's own nouns reach help and completion through a cache keyed by
 * its config's content: a miss evaluates the config, a hit does not, an edit
 * misses, and a config that fails to load leaves the program's own nouns.
 */

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { capabilities } from "../../capabilities/index.js";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import { projectNounsCacheDir } from "../runtime/paths.js";
import { projectModules, readProjectNouns } from "./projectNouns.js";

/** A story for one noun, as a project config declares it. */
const story = (noun: string) => ({
  noun,
  description: `List ${noun}s.`,
  list: {
    query: `SELECT ?uri ?name WHERE { ?uri a ex:Thing ; ex:name ?name }`,
    columns: [{ field: "uri" }, { field: "name" }],
  },
});

/** A project directory whose config declares `nouns`. */
const projectWith = (...nouns: string[]): string => {
  const cwd = mkdtempSync(join(tmpdir(), "project-nouns-"));
  writeConfig(cwd, nouns);
  return cwd;
};

const writeConfig = (cwd: string, nouns: string[]): void => {
  writeFileSync(
    join(cwd, PROJECT_CONFIG_FILENAME),
    `export default ${JSON.stringify({ stories: nouns.map(story) })};\n`,
  );
};

/** The cache entries written so far. */
const cacheEntries = (): string[] => {
  try {
    return readdirSync(projectNounsCacheDir());
  } catch {
    return [];
  }
};

describe("readProjectNouns (PROTECTED)", () => {
  it("answers nothing where no project config is found", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "project-none-"));
    writeFileSync(join(cwd, ".git"), "");
    expect(await readProjectNouns(cwd)).toEqual({ stories: [], prefixes: {} });
  });

  it("evaluates the config on a missing cache and caches its stories", async () => {
    const before = cacheEntries().length;
    const nouns = await readProjectNouns(projectWith("herb"));
    expect(nouns.problem).toBeUndefined();
    expect(nouns.stories.map((s) => s.noun)).toEqual(["herb"]);
    expect(cacheEntries().length).toBe(before + 1);
  });

  it("serves a current cache without evaluating the config", async () => {
    const cwd = projectWith("spice");
    await readProjectNouns(cwd);
    // Rewrite the entry for this content: a hit must answer from it.
    const entry = cacheEntries()
      .map((name) => join(projectNounsCacheDir(), name))
      .find((path) => readFileSync(path, "utf-8").includes('"spice"'));
    expect(entry).toBeDefined();
    writeFileSync(
      entry as string,
      JSON.stringify({ stories: [story("cached")], prefixes: {} }),
    );
    const nouns = await readProjectNouns(cwd);
    expect(nouns.stories.map((s) => s.noun)).toEqual(["cached"]);
  });

  it("misses a stale entry once the config's content changes", async () => {
    const cwd = projectWith("salt");
    expect((await readProjectNouns(cwd)).stories[0]?.noun).toBe("salt");
    writeConfig(cwd, ["pepper"]);
    expect((await readProjectNouns(cwd)).stories[0]?.noun).toBe("pepper");
  });

  it("says why a broken config's nouns are absent, and caches nothing", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "project-broken-"));
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      "export default { stories: [ ;\n",
    );
    const before = cacheEntries().length;
    const nouns = await readProjectNouns(cwd);
    expect(nouns.stories).toEqual([]);
    expect(nouns.problem).toMatch(/Cannot load project config/);
    expect(cacheEntries().length).toBe(before);
  });

  it("says why an invalid story's nouns are absent", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "project-invalid-"));
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      'export default { stories: [{ noun: "Bad Noun", list: {} }] };\n',
    );
    expect((await readProjectNouns(cwd)).problem).toBeDefined();
  });
});

describe("projectModules (PROTECTED)", () => {
  it("appends a project noun to the program's own", async () => {
    const nouns = await readProjectNouns(projectWith("garnish"));
    const modules = projectModules(capabilities, nouns);
    expect(modules.map((m) => m.name)).toContain("garnish");
    expect(modules.length).toBe(capabilities.length + 1);
  });

  it("replaces a shipped story of the same noun", async () => {
    const nouns = await readProjectNouns(projectWith("recipe"));
    const modules = projectModules(capabilities, nouns);
    expect(modules.filter((m) => m.name === "recipe")).toHaveLength(1);
    expect(modules.length).toBe(capabilities.length);
  });

  it("refuses a story claiming a built-in command", async () => {
    const nouns = await readProjectNouns(projectWith("doctor"));
    expect(() => projectModules(capabilities, nouns)).toThrow(
      /collides with a built-in command/,
    );
  });
});
