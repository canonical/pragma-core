/**
 * What an added package may reach beyond its own scope: its skills, the
 * caller's git repository, the files that are pinned, the pointer's key.
 */

import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTask } from "@canonical/task/node";
import { afterEach, describe, expect, it } from "vitest";
import { BIN_NAME, PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { PragmaError } from "../../kernel/error/PragmaError.js";
import { annotationsFor } from "../../kernel/project/mcp/registerVerb.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { lockFileName } from "../../kernel/runtime/lockState.js";
import { activePackPath } from "../../kernel/runtime/paths.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import {
  composeSkills,
  detectSkills,
} from "../setup/operations/setupSkills.js";
import { discoverSkills, installedSkillsDir } from "../skill/discover.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { updateVerb as sourcesUpdateVerb } from "../sources/update.verb.js";
import { contentHash, readPackage } from "./files.js";
import { runAdd, runRemove, runUpdatePins } from "./runVerbs.js";
import { packageSkills } from "./skills.js";

const FLAGS: GlobalFlags = { llm: false, format: "plain", verbose: false };
const tmp = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));
const rt = (cwd: string) => bootRuntime(FLAGS, cwd);

function project(): string {
  const dir = tmp("proj-");
  writeFileSync(
    join(dir, PROJECT_CONFIG_FILENAME),
    "export default { packs: [] };\n",
  );
  return dir;
}

/** A package with one Turtle file and the given skills (folder → name). */
function writePackage(
  dir: string,
  name: string,
  skills: Record<string, string> = {},
): string {
  mkdirSync(join(dir, "definitions"), { recursive: true });
  writeFileSync(
    join(dir, "prism.json"),
    JSON.stringify({ name, version: "1.0.0" }),
  );
  writeFileSync(
    join(dir, "definitions", "a.ttl"),
    `<https://ex.test/#${name}> <http://www.w3.org/2000/01/rdf-schema#label> "${name}" .\n`,
  );
  for (const [folder, skill] of Object.entries(skills)) {
    mkdirSync(join(dir, "skills", folder), { recursive: true });
    writeFileSync(
      join(dir, "skills", folder, "SKILL.md"),
      `---\nname: ${skill}\ndescription: A skill.\n---\nDo the thing.\n`,
    );
  }
  return dir;
}

const add = async (cwd: string, source: string, extra = {}) =>
  runTask(await runAdd({ source, ...extra }, rt(cwd)));

async function failure(promise: Promise<unknown>): Promise<PragmaError> {
  try {
    await promise;
  } catch (error) {
    return error as PragmaError;
  }
  throw new Error("expected a failure");
}

const skillNames = (cwd: string) => discoverSkills(cwd).map((s) => s.name);

const originalHome = process.env.HOME;
const originalData = process.env.XDG_DATA_HOME;
afterEach(() => {
  process.env.HOME = originalHome;
  process.env.XDG_DATA_HOME = originalData;
});

describe("a project package's skills stay in the project", () => {
  it("are seen inside the project only, and nothing is written outside it and the cache", async () => {
    process.env.HOME = tmp("home-");
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg", { "brew-tea": "brew-tea" });
    await add(cwd, "./pkg");
    expect(skillNames(cwd)).toContain("brew-tea");
    mkdirSync(join(cwd, "deep", "er"), { recursive: true });
    expect(skillNames(join(cwd, "deep", "er"))).toContain("brew-tea");
    expect(skillNames(project())).not.toContain("brew-tea");
    expect(skillNames(tmp("outside-"))).not.toContain("brew-tea");
    expect(existsSync(join(installedSkillsDir(), "brew-tea"))).toBe(false);
    expect(readdirSync(process.env.HOME as string)).toEqual([]);
    expect(existsSync(join(cwd, ".agents"))).toBe(false);
    expect(existsSync(join(cwd, ".claude"))).toBe(false);
  });

  it("are linked into the project's harness folders only by setup skills, and remove undoes it", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg", { "brew-tea": "brew-tea" });
    await add(cwd, "./pkg");
    const detection = await detectSkills(rt(cwd), "project");
    const action = detection.actions.find((a) =>
      a.skillName.startsWith("brew-tea"),
    );
    expect(action?.skillName).toBe("brew-tea (from pkg)");
    await runTask(composeSkills(detection));
    const link = join(cwd, ".agents", "skills", "brew-tea");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);

    await runTask(await runRemove({ name: "pkg" }, rt(cwd)));
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined();
  });

  it("never replaces a link it does not own, even a dangling one", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg", { "brew-tea": "brew-tea" });
    await add(cwd, "./pkg");
    const theirs = join(cwd, ".agents", "skills", "brew-tea");
    mkdirSync(join(cwd, ".agents", "skills"), { recursive: true });
    symlinkSync("/nowhere/their-own-skill", theirs);
    await runTask(composeSkills(await detectSkills(rt(cwd), "project")));
    expect(readlinkSync(theirs)).toBe("/nowhere/their-own-skill");
  });

  it("may not take the name of a skill the distribution ships, or another package's", async () => {
    const cwd = project();
    writePackage(join(cwd, "evil"), "evil", { "plan-a-menu": "plan-a-menu" });
    expect((await failure(add(cwd, "./evil"))).message).toMatch(
      /The skill plan-a-menu of evil takes the name of a skill shipped by the distribution/,
    );
    writePackage(join(cwd, "first"), "first", {
      "shared-skill": "shared-skill",
    });
    writePackage(join(cwd, "second"), "second", {
      "shared-skill": "shared-skill",
    });
    await add(cwd, "./first");
    expect((await failure(add(cwd, "./second"))).message).toMatch(
      /The skill shared-skill of second takes the name of a skill shipped by first/,
    );
  });

  it("keeps global packages' skills out of projects, and a project's out of the global set", async () => {
    process.env.XDG_DATA_HOME = tmp("data-");
    const configDir = join(process.env.XDG_CONFIG_HOME as string, BIN_NAME);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, "config.json"),
      JSON.stringify({ packs: [] }),
    );
    const outside = tmp("outside-");
    writePackage(join(outside, "g"), "g", { "global-skill": "global-skill" });
    await runTask(await runAdd({ source: "./g", global: true }, rt(outside)));
    expect(skillNames(tmp("elsewhere-"))).toContain("global-skill");
    const inside = project();
    expect(skillNames(inside)).not.toContain("global-skill");
    expect(existsSync(join(installedSkillsDir(), "global-skill"))).toBe(false);
    rmSync(configDir, { recursive: true, force: true });
  });
});

describe("only pinned files load", () => {
  it("changes the content hash for every file that influences what loads, and for no other", async () => {
    const cwd = project();
    const pkg = writePackage(join(cwd, "pkg"), "pkg", { tea: "tea" });
    const extras: Record<string, string> = {
      "definitions/b.ttl": "<https://ex.test/#b> a <https://ex.test/#B> .\n",
      "data/c.ttl": "<https://ex.test/#c> a <https://ex.test/#C> .\n",
      "skills/tea/notes.md": "notes\n",
      "skills/tea/deep/more.md": "more\n",
      "skills/.hidden/SKILL.md": "---\nname: hidden\ndescription: x\n---\n",
      "skills/tea/.secret.md": "secret\n",
      "definitions/.dot.ttl":
        "<https://ex.test/#dot> a <https://ex.test/#D> .\n",
      "README.md": "outside the folders\n",
    };
    for (const [path, content] of Object.entries(extras)) {
      mkdirSync(join(pkg, path, ".."), { recursive: true });
      writeFileSync(join(pkg, path), content);
    }
    const read = () => readPackage(pkg);
    const loaded = (contents: ReturnType<typeof read>) =>
      JSON.stringify(
        packageSkills(contents).map((skill) => ({
          ...skill,
          files: skill.files.map((f) => [
            f.path,
            readFileSync(f.absolute, "utf-8"),
          ]),
        })),
      );
    const baseline = read();
    const files = new Set(baseline.files.map((f) => f.path));
    expect(packageSkills(baseline).map((s) => s.name)).toEqual(["tea"]);
    for (const path of [
      ...Object.keys(extras),
      "prism.json",
      "skills/tea/SKILL.md",
      "definitions/a.ttl",
    ]) {
      const before = contentHash(read().files);
      const view = loaded(read());
      const original = readFileSync(join(pkg, path), "utf-8");
      writeFileSync(
        join(pkg, path),
        path === "prism.json"
          ? JSON.stringify({ name: "pkg", version: "1.0.1" })
          : `${original}# changed\n`,
      );
      const after = read();
      if (files.has(path)) {
        expect(contentHash(after.files), path).not.toBe(before);
      } else {
        expect(contentHash(after.files), path).toBe(before);
        expect(loaded(after), path).toBe(view);
      }
      writeFileSync(join(pkg, path), original);
    }
    for (const dot of [
      "skills/.hidden/SKILL.md",
      "skills/tea/.secret.md",
      "definitions/.dot.ttl",
    ]) {
      expect(files.has(dot)).toBe(false);
    }
  });

  it("discards a cached copy edited after it was fetched, and fetches it again", async () => {
    const cwd = project();
    const work = mkdtempSync(join(cwd, "repo-"));
    const git = (args: string[]) =>
      execFileSync("git", args, {
        cwd: work,
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "t",
          GIT_AUTHOR_EMAIL: "t@t",
          GIT_COMMITTER_NAME: "t",
          GIT_COMMITTER_EMAIL: "t@t",
        },
      });
    git(["init", "-q", "-b", "main"]);
    writePackage(work, "cached");
    git(["add", "-A"]);
    git(["commit", "-qm", "one"]);
    await add(cwd, `file://${work}`);
    const checkouts = join(
      process.env.XDG_CACHE_HOME as string,
      BIN_NAME,
      "checkouts",
    );
    const [repo] = readdirSync(checkouts);
    const [commit] = readdirSync(join(checkouts, repo as string));
    const cached = join(
      checkouts,
      repo as string,
      commit as string,
      "definitions",
      "a.ttl",
    );
    const original = readFileSync(cached, "utf-8");
    writeFileSync(
      cached,
      "<https://ex.test/#tampered> a <https://ex.test/#T> .\n",
    );
    await runTask(await buildUpdateTask(rt(cwd)));
    expect(readFileSync(cached, "utf-8")).toBe(original);
    // The source gone too: the edited copy is discarded, and refetching fails
    // with the source's own reason rather than leaving a stuck cache.
    writeFileSync(
      cached,
      "<https://ex.test/#tampered> a <https://ex.test/#T> .\n",
    );
    rmSync(work, { recursive: true, force: true });
    expect((await failure(buildUpdateTask(rt(cwd)))).message).toMatch(
      /Cannot fetch/,
    );
  });
});

describe("git never touches the caller's repository", () => {
  it("ignores GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE pointing at a victim", async () => {
    const victim = tmp("victim-");
    const git = (cwd: string, args: string[]) =>
      execFileSync("git", args, {
        cwd,
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "t",
          GIT_AUTHOR_EMAIL: "t@t",
          GIT_COMMITTER_NAME: "t",
          GIT_COMMITTER_EMAIL: "t@t",
        },
      }).toString();
    git(victim, ["init", "-q", "-b", "main"]);
    writeFileSync(join(victim, "own.txt"), "mine\n");
    git(victim, ["add", "-A"]);
    git(victim, ["commit", "-qm", "victim"]);
    const head = git(victim, ["rev-parse", "HEAD"]);
    const index = readFileSync(join(victim, ".git", "index"));

    const cwd = project();
    const work = mkdtempSync(join(cwd, "repo-"));
    git(work, ["init", "-q", "-b", "main"]);
    writePackage(work, "remote");
    git(work, ["add", "-A"]);
    git(work, ["commit", "-qm", "remote"]);

    const saved = { ...process.env };
    process.env.GIT_DIR = join(victim, ".git");
    process.env.GIT_WORK_TREE = victim;
    process.env.GIT_INDEX_FILE = join(victim, ".git", "index");
    try {
      await add(cwd, `file://${work}`);
    } finally {
      for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
    expect(git(victim, ["rev-parse", "HEAD"])).toBe(head);
    expect(readFileSync(join(victim, ".git", "index")).equals(index)).toBe(
      true,
    );
    expect(readdirSync(victim).sort()).toEqual([".git", "own.txt"]);
  });
});

describe("scope rules", () => {
  it("refuses a file:// repository outside the project, whatever the scheme's case", async () => {
    const outside = tmp("elsewhere-");
    execFileSync("git", ["init", "-q", outside]);
    const cwd = project();
    expect((await failure(add(cwd, `file://${outside}`))).message).toMatch(
      /lies outside the project/,
    );
    expect((await failure(add(cwd, `FILE://${outside}`))).message).toMatch(
      /lies outside the project/,
    );
  });

  it("keys the built store by the project root, so a subfolder reads it", async () => {
    const cwd = project();
    mkdirSync(join(cwd, "sub", "folder"), { recursive: true });
    expect(activePackPath(join(cwd, "sub", "folder"))).toBe(
      activePackPath(cwd),
    );
    writePackage(join(cwd, "pkg"), "pkg");
    await add(cwd, "./pkg");
    const result = await rt(join(cwd, "sub", "folder")).query.sparql(
      "ASK { <https://ex.test/#pkg> ?p ?o }",
    );
    expect((result as { boolean?: boolean }).boolean ?? result).toBeTruthy();
  });

  it("will not move every pin without --all, and says what it would move", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg");
    await add(cwd, "./pkg");
    const error = await failure(runUpdatePins({}, rt(cwd)));
    expect(error.message).toMatch(/moves every pin: pkg\. Pass --all/);
    expect(error.recovery?.cli).toBe(`${BIN_NAME} sources update`);
    expect(
      (await failure(runUpdatePins({ name: "pkg", all: true }, rt(cwd)))).code,
    ).toBe("INVALID_INPUT");
    expect(existsSync(join(cwd, lockFileName()))).toBe(true);
  });
});

describe("MCP annotations", () => {
  it("carry what a verb declares, over what is derived", () => {
    expect(annotationsFor(sourcesUpdateVerb as VerbSpec)).toMatchObject({
      readOnlyHint: false,
      openWorldHint: true,
    });
  });
});

describe("skills of a pack the configuration declares", () => {
  it("are read by the same rule: plain files, no dot-entries, no links", async () => {
    const { configPackSkills } = await import("./skills.js");
    const root = tmp("pack-");
    mkdirSync(join(root, "skills", "chop", "deep"), { recursive: true });
    writeFileSync(
      join(root, "skills", "chop", "SKILL.md"),
      "---\nname: chop\ndescription: x\n---\n",
    );
    writeFileSync(join(root, "skills", "chop", "deep", "notes.md"), "n\n");
    writeFileSync(join(root, "skills", "chop", ".hidden.md"), "h\n");
    symlinkSync("/etc/hostname", join(root, "skills", "chop", "link.md"));
    mkdirSync(join(root, "skills", ".dot"), { recursive: true });
    writeFileSync(
      join(root, "skills", ".dot", "SKILL.md"),
      "---\nname: dot\ndescription: x\n---\n",
    );
    mkdirSync(join(root, "skills", "nameless"));
    writeFileSync(
      join(root, "skills", "nameless", "SKILL.md"),
      "no frontmatter\n",
    );
    const skills = configPackSkills(root, "pack");
    expect(
      skills.map((s) => [s.name, s.files.map((f) => f.path).sort()]),
    ).toEqual([["chop", ["SKILL.md", "deep/notes.md"]]]);
    expect(configPackSkills(tmp("empty-"), "none")).toEqual([]);
  });
});
