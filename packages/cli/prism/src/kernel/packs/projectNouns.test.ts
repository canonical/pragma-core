/**
 * The project-nouns cache: written from an evaluated config, read without
 * running any project code, validated whole on read, private on disk, and
 * never letting a project noun replace one the program already holds.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { capabilities } from "../../capabilities/index.js";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import { projectNounsCacheDir } from "../runtime/paths.js";
import {
  forgetProjectNouns,
  projectModules,
  readProjectNouns,
  writeProjectNouns,
} from "./projectNouns.js";
import { parsePackDefinition } from "./schema.js";
import type { PackDefinition } from "./types.js";

/** A story for one noun. */
const story = (noun: string, description = `List ${noun}s.`): PackDefinition =>
  parsePackDefinition(
    {
      noun,
      description,
      list: {
        query: "SELECT ?uri ?name WHERE { ?uri a ex:Thing ; ex:name ?name }",
        columns: [{ field: "uri" }, { field: "name" }],
      },
    },
    "test",
  );

/** A project directory with a config that would throw if anything ran it. */
const project = (): { cwd: string; config: string } => {
  const cwd = mkdtempSync(join(tmpdir(), "project-nouns-"));
  writeFileSync(join(cwd, ".git"), "");
  const config = join(cwd, PROJECT_CONFIG_FILENAME);
  writeFileSync(config, 'throw new Error("the config ran");\n');
  return { cwd, config };
};

/** The one cache file written for the latest write. */
const onlyEntry = (before: Set<string>): string => {
  const added = readdirSync(projectNounsCacheDir()).filter(
    (name) => !before.has(name),
  );
  expect(added).toHaveLength(1);
  return join(projectNounsCacheDir(), added[0] as string);
};

const entries = (): Set<string> => {
  try {
    return new Set(readdirSync(projectNounsCacheDir()));
  } catch {
    return new Set();
  }
};

describe("readProjectNouns — the cache only (PROTECTED)", () => {
  it("answers nothing where no project config is found", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "project-none-"));
    writeFileSync(join(cwd, ".git"), "");
    expect(await readProjectNouns(cwd)).toEqual({ stories: [], prefixes: {} });
  });

  it("answers unrecorded on a miss, without running the config", async () => {
    const { cwd, config } = project();
    const nouns = await readProjectNouns(cwd);
    expect(nouns).toMatchObject({ configPath: config, unrecorded: true });
    expect(nouns.stories).toEqual([]);
  });

  it("reads back what a command wrote, privately on disk", async () => {
    const { cwd, config } = project();
    const before = entries();
    writeProjectNouns(config, [story("herb")], { ex: "https://ex.invalid/" });
    const file = onlyEntry(before);
    expect(statSync(projectNounsCacheDir()).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const nouns = await readProjectNouns(cwd);
    expect(nouns.unrecorded).toBeUndefined();
    expect(nouns.stories.map((s) => s.noun)).toEqual(["herb"]);
    expect(nouns.prefixes).toEqual({ ex: "https://ex.invalid/" });
  });

  it("forgets a config whose evaluation failed", async () => {
    const { cwd, config } = project();
    writeProjectNouns(config, [story("herb")], {});
    forgetProjectNouns(config);
    expect((await readProjectNouns(cwd)).unrecorded).toBe(true);
  });

  it.each([
    [
      "a noun holding newlines",
      {
        noun: "herb\nfake",
        list: { query: "SELECT ?uri WHERE {}", columns: [{ field: "uri" }] },
      },
    ],
    ["an entry that is no story", { noun: "bad" }],
  ])("drops and deletes the whole file for %s", async (_, planted) => {
    const { cwd, config } = project();
    const before = entries();
    writeProjectNouns(config, [story("herb")], {});
    const file = onlyEntry(before);
    writeFileSync(
      file,
      JSON.stringify({ stories: [story("herb"), planted], prefixes: {} }),
    );
    expect((await readProjectNouns(cwd)).unrecorded).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it("refuses to read through a symlink", async () => {
    const { cwd, config } = project();
    const before = entries();
    writeProjectNouns(config, [story("herb")], {});
    const file = onlyEntry(before);
    const elsewhere = join(mkdtempSync(join(tmpdir(), "elsewhere-")), "x.json");
    writeFileSync(
      elsewhere,
      JSON.stringify({ stories: [story("herb")], prefixes: {} }),
    );
    rmSync(file);
    symlinkSync(elsewhere, file);
    expect((await readProjectNouns(cwd)).unrecorded).toBe(true);
    rmSync(file);
  });
});

describe("projectModules (PROTECTED)", () => {
  it("appends a project noun", () => {
    const modules = projectModules(capabilities, {
      stories: [story("garnish")],
      prefixes: {},
    });
    expect(modules.map((m) => m.name)).toContain("garnish");
    expect(modules.length).toBe(capabilities.length + 1);
  });

  it("never replaces a built-in command or the distribution's noun", () => {
    const modules = projectModules(capabilities, {
      stories: [story("config"), story("recipe")],
      prefixes: {},
    });
    expect(modules).toEqual(capabilities);
  });

  it("strips terminal control characters from what help shows", () => {
    const osc = "List herbs.\u001b]0;pwned\u0007 ‮evil";
    const [module] = projectModules(capabilities, {
      stories: [story("herb", osc)],
      prefixes: {},
    }).slice(-1);
    const summary = module?.verbs[0]?.summary ?? "";
    expect(summary).toBe("List herbs.]0;pwned evil");
    for (const unsafe of ["\u001b", "\u0007", "\u202e"]) {
      expect(summary.includes(unsafe)).toBe(false);
    }
  });
});

describe("the cache folder", () => {
  it("is not written through a symlinked folder", () => {
    const dir = projectNounsCacheDir();
    rmSync(dir, { recursive: true, force: true });
    const target = mkdtempSync(join(tmpdir(), "target-"));
    mkdirSync(join(dir, ".."), { recursive: true });
    symlinkSync(target, dir);
    writeProjectNouns(project().config, [story("herb")], {});
    expect(readdirSync(target)).toEqual([]);
    rmSync(dir);
  });
});
