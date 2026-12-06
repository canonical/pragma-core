/**
 * The third review's cases: crafted tree names, look-alike skill names,
 * SHA-256 repositories, and the cache's failure paths.
 */

import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTask } from "@canonical/task/node";
import { afterEach, describe, expect, it } from "vitest";
import { BIN_NAME, PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { PragmaError } from "../../kernel/error/PragmaError.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { checkTreePath } from "../../kernel/runtime/refs/gitOps.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { parseLock } from "./lockfile.js";
import { runAdd } from "./runVerbs.js";

const FLAGS: GlobalFlags = { llm: false, format: "plain", verbose: false };
const tmp = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));
const rt = (cwd: string) => bootRuntime(FLAGS, cwd);
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
const git = (cwd: string, args: string[], input?: Buffer | string) =>
  execFileSync("git", args, {
    cwd,
    env,
    ...(input === undefined ? {} : { input }),
  })
    .toString()
    .trim();

function project(): string {
  const dir = tmp("proj-");
  writeFileSync(
    join(dir, PROJECT_CONFIG_FILENAME),
    "export default { packs: [] };\n",
  );
  return dir;
}

async function failure(promise: Promise<unknown>): Promise<PragmaError> {
  try {
    await promise;
  } catch (error) {
    return error as PragmaError;
  }
  throw new Error("expected a failure");
}

const originalCache = process.env.XDG_CACHE_HOME;
afterEach(() => {
  process.env.XDG_CACHE_HOME = originalCache;
});

/** A raw tree object, entries written as given — names git would refuse. */
function rawTree(
  repo: string,
  entries: { mode: string; name: string; oid: string }[],
): string {
  const body = Buffer.concat(
    entries.map((e) =>
      Buffer.concat([
        Buffer.from(`${e.mode} ${e.name}\0`),
        Buffer.from(e.oid, "hex"),
      ]),
    ),
  );
  return git(
    repo,
    ["hash-object", "--literally", "-t", "tree", "-w", "--stdin"],
    body,
  );
}

describe("a crafted tree name is refused, never normalised", () => {
  it.each([
    "a/../../x.ttl",
    "../prism.json",
    "pkg/.git/config",
    "pkg/.GIT/x",
    "a\nb",
    "a\\b",
    "a//b",
    "./a",
    "a\0b",
  ])("refuses %j", (path) => {
    expect(() => checkTreePath(path)).toThrow(/not a plain relative path/);
  });

  it("accepts ordinary names, dot-files included", () => {
    for (const path of [
      "pkg/data/a.ttl",
      ".gitattributes",
      "pkg/.hidden",
      "a-b_c.d",
    ]) {
      expect(() => checkTreePath(path)).not.toThrow();
    }
  });

  it("refuses a repository whose tree climbs out with '..', writing nothing", async () => {
    process.env.XDG_CACHE_HOME = tmp("cache-");
    const cwd = project();
    const repo = mkdtempSync(join(cwd, "repo-"));
    git(repo, ["init", "-q", "-b", "main"]);
    const manifest = git(
      repo,
      ["hash-object", "-w", "--stdin"],
      JSON.stringify({ name: "evil", version: "1.0.0" }),
    );
    const ttl = git(
      repo,
      ["hash-object", "-w", "--stdin"],
      "<https://ex.test/#x> a <https://ex.test/#X> .\n",
    );
    const up = rawTree(repo, [{ mode: "100644", name: "x.ttl", oid: ttl }]);
    const data = rawTree(repo, [{ mode: "40000", name: "..", oid: up }]);
    const pkg = rawTree(repo, [
      { mode: "40000", name: "data", oid: data },
      { mode: "100644", name: "prism.json", oid: manifest },
    ]);
    const root = rawTree(repo, [{ mode: "40000", name: "pkg", oid: pkg }]);
    const commit = git(repo, ["commit-tree", root, "-m", "crafted"]);
    git(repo, ["update-ref", "refs/heads/main", commit]);
    const error = await failure(
      runAdd({ source: `file://${repo}`, subpath: "pkg" }, rt(cwd)),
    );
    expect(error.message).toMatch(/Cannot fetch|not a plain relative path/);
    const checkouts = join(
      process.env.XDG_CACHE_HOME as string,
      BIN_NAME,
      "checkouts",
    );
    for (const folder of existsSync(checkouts) ? readdirSync(checkouts) : []) {
      expect(readdirSync(join(checkouts, folder))).toEqual([]);
    }
  });
});

describe("a package's skill names are plain and agree", () => {
  it.each([
    ["zero-width joiner", "brew‍tea"],
    ["Cyrillic a", "brew-tеa"],
    ["full-width letter", "ｂrew-tea"],
    ["combining mark", "brew-teá"],
    ["upper case", "Brew-tea"],
  ])("refuses a %s", async (_, name) => {
    const cwd = project();
    const pkg = join(cwd, "pkg");
    mkdirSync(join(pkg, "definitions"), { recursive: true });
    writeFileSync(
      join(pkg, "prism.json"),
      JSON.stringify({ name: "pkg", version: "1.0.0" }),
    );
    writeFileSync(
      join(pkg, "definitions", "a.ttl"),
      "<https://ex.test/#a> a <https://ex.test/#A> .\n",
    );
    mkdirSync(join(pkg, "skills", name), { recursive: true });
    writeFileSync(
      join(pkg, "skills", name, "SKILL.md"),
      `---\nname: ${name}\ndescription: x\n---\n`,
    );
    expect(
      (await failure(runAdd({ source: "./pkg" }, rt(cwd)))).message,
    ).toMatch(/lowercase ASCII letters, digits and hyphens/);
  });

  it("refuses a folder and a SKILL.md name that differ", async () => {
    const cwd = project();
    const pkg = join(cwd, "pkg");
    mkdirSync(join(pkg, "skills", "brew-tea"), { recursive: true });
    writeFileSync(
      join(pkg, "prism.json"),
      JSON.stringify({ name: "pkg", version: "1.0.0" }),
    );
    mkdirSync(join(pkg, "definitions"));
    writeFileSync(
      join(pkg, "definitions", "a.ttl"),
      "<https://ex.test/#a> a <https://ex.test/#A> .\n",
    );
    writeFileSync(
      join(pkg, "skills", "brew-tea", "SKILL.md"),
      "---\nname: other-name\ndescription: x\n---\n",
    );
    expect(
      (await failure(runAdd({ source: "./pkg" }, rt(cwd)))).message,
    ).toMatch(/must be the same/);
  });
});

/** A repository inside `cwd` holding a package at `pkg/`, in the given format. */
function repository(cwd: string, format: "sha1" | "sha256" = "sha1"): string {
  const repo = mkdtempSync(join(cwd, "repo-"));
  git(repo, ["init", "-q", "-b", "main", `--object-format=${format}`]);
  mkdirSync(join(repo, "pkg", "definitions"), { recursive: true });
  writeFileSync(
    join(repo, "pkg", "prism.json"),
    JSON.stringify({ name: "fromrepo", version: "1.0.0" }),
  );
  writeFileSync(
    join(repo, "pkg", "definitions", "a.ttl"),
    "<https://ex.test/#r> a <https://ex.test/#R> .\n",
  );
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-qm", "one"]);
  return repo;
}

describe("repositories and the cache", () => {
  it("reads a SHA-256 repository", async () => {
    const cwd = project();
    const repo = repository(cwd, "sha256");
    await runTask(
      await runAdd({ source: `file://${repo}`, subpath: "pkg" }, rt(cwd)),
    );
    const lock = parseLock(
      execFileSync("cat", [join(cwd, `${BIN_NAME}.lock`)]).toString(),
      "lock",
    );
    const entry = lock.packages.fromrepo as { commit: string };
    expect(entry.commit).toMatch(/^[0-9a-f]{64}$/);
  });

  it("leaves no folder behind for a subpath the commit does not have", async () => {
    process.env.XDG_CACHE_HOME = tmp("cache-");
    const cwd = project();
    const repo = repository(cwd);
    expect(
      (
        await failure(
          runAdd({ source: `file://${repo}`, subpath: "nope" }, rt(cwd)),
        )
      ).message,
    ).toMatch(/has no folder nope/);
    const checkouts = join(
      process.env.XDG_CACHE_HOME as string,
      BIN_NAME,
      "checkouts",
    );
    for (const folder of readdirSync(checkouts)) {
      expect(readdirSync(join(checkouts, folder))).toEqual([]);
    }
  });

  it("says how to recover from a cached copy it cannot delete", async () => {
    process.env.XDG_CACHE_HOME = tmp("cache-");
    const cwd = project();
    const repo = repository(cwd);
    await runTask(
      await runAdd({ source: `file://${repo}`, subpath: "pkg" }, rt(cwd)),
    );
    const checkouts = join(
      process.env.XDG_CACHE_HOME as string,
      BIN_NAME,
      "checkouts",
    );
    const [folder] = readdirSync(checkouts);
    const parent = join(checkouts, folder as string);
    const [commit] = readdirSync(parent);
    writeFileSync(
      join(parent, commit as string, "pkg", "definitions", "a.ttl"),
      "tampered\n",
    );
    chmodSync(parent, 0o555);
    try {
      const error = await failure(buildUpdateTask(rt(cwd)));
      expect(error.code).toBe("CONFIG_ERROR");
      expect(error.message).toMatch(/cannot be deleted/);
      expect(error.recovery?.message).toMatch(/writable or delete it yourself/);
    } finally {
      chmodSync(parent, 0o755);
    }
  });

  it("sends a broken lock to version control, not to a bare update", () => {
    try {
      parseLock("{", "x.lock");
      expect.unreachable();
    } catch (error) {
      const recovery = (error as PragmaError).recovery;
      expect(recovery?.message).toMatch(/Restore it from version control/);
      expect(recovery?.cli).toBe(`${BIN_NAME} sources update`);
    }
  });
});

describe("what an added package's skill says about itself", () => {
  it("is printed without terminal control or direction marks", async () => {
    const { discoverSkills } = await import("../skill/discover.js");
    const cwd = project();
    const pkg = join(cwd, "pkg");
    mkdirSync(join(pkg, "skills", "brew-tea"), { recursive: true });
    mkdirSync(join(pkg, "definitions"));
    writeFileSync(
      join(pkg, "prism.json"),
      JSON.stringify({ name: "pkg", version: "1.0.0" }),
    );
    writeFileSync(
      join(pkg, "definitions", "a.ttl"),
      "<https://ex.test/#a> a <https://ex.test/#A> .\n",
    );
    writeFileSync(
      join(pkg, "skills", "brew-tea", "SKILL.md"),
      "---\nname: brew-tea\ndescription: Brew\u001b]0;pwned\u0007 tea ‮evil\n---\n",
    );
    await runTask(await runAdd({ source: "./pkg" }, rt(cwd)));
    const skill = discoverSkills(cwd).find((s) => s.name === "brew-tea");
    expect(skill?.description).toBe("Brew]0;pwned tea evil");
  });
});
