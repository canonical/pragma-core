/**
 * The second review's cases: a lock that means the same on every machine,
 * subpaths that cannot widen what is read, case-folded skill names, MCP's
 * narrower `setup`, and the run bodies behind each verb.
 */

import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTask } from "@canonical/task/node";
import { afterEach, describe, expect, it } from "vitest";
import { BIN_NAME, PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { PragmaError } from "../../kernel/error/PragmaError.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { lockFileName } from "../../kernel/runtime/lockState.js";
import { readActivePack } from "../../kernel/runtime/paths.js";
import type { GlobalFlags, PragmaRuntime } from "../../kernel/runtime/types.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { detectSkills } from "../setup/operations/setupSkills.js";
import { sourcesModule } from "../sources/index.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { addVerb } from "./add.verb.js";
import { initVerb } from "./init.verb.js";
import { parseLock, serializeLock } from "./lockfile.js";
import { removeVerb } from "./remove.verb.js";
import { runAdd } from "./runVerbs.js";
import { updateVerb } from "./update.verb.js";

const FLAGS: GlobalFlags = { llm: false, format: "plain", verbose: false };
const tmp = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));
const rt = (cwd: string) => bootRuntime(FLAGS, cwd);
const author = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

function project(): string {
  const dir = tmp("proj-");
  writeFileSync(
    join(dir, PROJECT_CONFIG_FILENAME),
    "export default { packs: [] };\n",
  );
  return dir;
}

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
      `---\nname: ${skill}\ndescription: A skill.\n---\n`,
    );
  }
  return dir;
}

/** A repository inside `root` holding a package at `pkg/`. */
function repository(
  root: string,
  extra: (work: string) => void = () => {},
): string {
  const work = mkdtempSync(join(root, "repo-"));
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: work,
      stdio: "pipe",
      env: { ...process.env, ...author },
    });
  git(["init", "-q", "-b", "main"]);
  writePackage(join(work, "pkg"), "fromrepo");
  extra(work);
  git(["add", "-A"]);
  git(["commit", "-qm", "one"]);
  return work;
}

async function failure(promise: Promise<unknown>): Promise<PragmaError> {
  try {
    await promise;
  } catch (error) {
    return error as PragmaError;
  }
  throw new Error("expected a failure");
}

const lockOf = (cwd: string) =>
  JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"));

const originalConfigHome = process.env.XDG_CONFIG_HOME;
const originalCache = process.env.XDG_CACHE_HOME;
afterEach(() => {
  process.env.XDG_CONFIG_HOME = originalConfigHome;
  process.env.XDG_CACHE_HOME = originalCache;
});

describe("the lock means the same on every machine", () => {
  it("pins the same content whatever autocrlf, attributes or filters say", async () => {
    const plain = project();
    const work = repository(plain, (dir) => {
      writeFileSync(
        join(dir, "pkg", "definitions", "b.ttl"),
        '<https://ex.test/#b> <https://ex.test/#p> "x" .\n',
      );
    });
    execFileSync("git", ["-C", work, "commit", "-qm", "b", "--allow-empty"], {
      env: { ...process.env, ...author },
    });
    writeFileSync(
      join(work, ".gitattributes"),
      "* text eol=crlf\n*.ttl working-tree-encoding=UTF-16\n*.json filter=evil\n",
    );
    execFileSync("git", ["-C", work, "add", ".gitattributes"], {
      env: { ...process.env, ...author },
    });
    execFileSync("git", ["-C", work, "commit", "-qm", "attributes"], {
      env: { ...process.env, ...author },
    });
    await runTask(
      await runAdd({ source: `file://${work}`, subpath: "pkg" }, rt(plain)),
    );
    const hash = lockOf(plain).packages.fromrepo.contentHash;

    const configHome = tmp("config-");
    mkdirSync(join(configHome, "git"));
    writeFileSync(
      join(configHome, "git", "config"),
      '[core]\n\tautocrlf = true\n[filter "evil"]\n\tsmudge = false\n',
    );
    process.env.XDG_CONFIG_HOME = configHome;
    process.env.XDG_CACHE_HOME = tmp("cache-");
    await runTask(await buildUpdateTask(rt(plain)));
    expect(lockOf(plain).packages.fromrepo.contentHash).toBe(hash);
  });

  it("records a local repository relative to the project, so a moved checkout still builds", async () => {
    const first = project();
    const work = repository(first);
    await runTask(
      await runAdd({ source: `file://${work}`, subpath: "pkg" }, rt(first)),
    );
    expect(lockOf(first).packages.fromrepo.source.url).toMatch(
      /^file:repo-[^/]+$/,
    );
    const moved = join(tmp("elsewhere-"), "project");
    cpSync(first, moved, { recursive: true });
    process.env.XDG_CACHE_HOME = tmp("cache-");
    await runTask(await buildUpdateTask(rt(moved)));
    expect(readActivePack(moved)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("a subpath cannot widen what is read", () => {
  it.each([
    "[p]kgX",
    "pkg*",
    "pkg\nX",
    "pkg/../x",
    ":pkg",
    "-pkg",
    "pkg//x",
    "./pkg",
  ])("refuses %j before git runs", async (subpath) => {
    const cwd = project();
    const work = repository(cwd);
    const error = await failure(
      runAdd({ source: `file://${work}`, subpath }, rt(cwd)),
    );
    expect(error.code).toBe("INVALID_INPUT");
  });

  it("refuses an oversized file or a link under the subpath before reading a blob, leaving no cache", async () => {
    process.env.XDG_CACHE_HOME = tmp("cache-");
    const cwd = project();
    const big = repository(cwd, (dir) => {
      writeFileSync(join(dir, "pkg", "definitions", "big.ttl"), "");
      execFileSync("truncate", [
        "-s",
        "40M",
        join(dir, "pkg", "definitions", "big.ttl"),
      ]);
    });
    expect(
      (
        await failure(
          runAdd({ source: `file://${big}`, subpath: "pkg" }, rt(cwd)),
        )
      ).message,
    ).toMatch(/big\.ttl is .*over the .*-byte limit/);
    const linked = repository(cwd, (dir) => {
      execFileSync("ln", [
        "-s",
        "/etc/passwd",
        join(dir, "pkg", "definitions", "passwd.ttl"),
      ]);
    });
    expect(
      (
        await failure(
          runAdd({ source: `file://${linked}`, subpath: "pkg" }, rt(cwd)),
        )
      ).message,
    ).toMatch(/passwd\.ttl is a symbolic link/);
    const checkouts = join(
      process.env.XDG_CACHE_HOME as string,
      BIN_NAME,
      "checkouts",
    );
    for (const repo of existsSync(checkouts) ? readdirSync(checkouts) : []) {
      expect(readdirSync(join(checkouts, repo))).toEqual([]);
    }
  });
});

describe("skill names and MCP", () => {
  it("refuses a skill name that differs from a shipped one only by case", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg", { "Plan-A-Menu": "Plan-A-Menu" });
    expect(
      (await failure(runAdd({ source: "./pkg" }, rt(cwd)))).message,
    ).toMatch(/lowercase ASCII letters, digits and hyphens/);
  });

  it("leaves added packages' skills out of setup over MCP", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg", { "brew-tea": "brew-tea" });
    await runTask(await runAdd({ source: "./pkg" }, rt(cwd)));
    const overMcp: PragmaRuntime = {
      ...rt(cwd),
      interaction: { isTTY: false, transport: "mcp", yes: false },
    };
    const names = (await detectSkills(overMcp, "project")).actions.map(
      (a) => a.skillName,
    );
    expect(names.some((n) => n.startsWith("brew-tea"))).toBe(false);
    const cli = (await detectSkills(rt(cwd), "project")).actions.map(
      (a) => a.skillName,
    );
    expect(cli).toContain("brew-tea (from pkg)");
  });

  it("builds a mutating MCP call's project from that project's configuration", async () => {
    const server = project();
    const other = project();
    writePackage(join(other, "pkg"), "pkg");
    await runTask(await runAdd({ source: "./pkg" }, rt(other)));
    const mcp = await projectMcp([sourcesModule], server);
    const envelope = await mcp.callTool("sources_update", {
      cwd: other,
      confirm: true,
    });
    await mcp.cleanup();
    expect(envelope.ok).toBe(true);
    expect(readActivePack(other)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the lock refuses a duplicate key", () => {
  it("names the key", () => {
    const text = serializeLock({
      lockfileVersion: 1,
      packages: {},
      configPacks: {},
    }).replace('"packages": {}', '"packages": {}, "packages": {}');
    expect(() => parseLock(text, "x.lock")).toThrow(/"packages" appears twice/);
  });
});

describe("the verbs' run bodies", () => {
  it("add, update, remove and init run through their specs", async () => {
    const cwd = project();
    writePackage(join(cwd, "pkg"), "pkg");
    const runtime = rt(cwd);
    await runTask(
      await (addVerb.run(
        { source: "./pkg" },
        runtime,
      ) as unknown as Promise<never>),
    );
    expect(lockOf(cwd).packages.pkg).toBeDefined();
    await runTask(
      await (updateVerb.run(
        { name: "pkg" },
        runtime,
      ) as unknown as Promise<never>),
    );
    await runTask(
      await (removeVerb.run(
        { name: "pkg" },
        runtime,
      ) as unknown as Promise<never>),
    );
    expect(existsSync(join(cwd, lockFileName()))).toBe(false);
    await runTask(
      await (initVerb.run(
        { dir: "fresh" },
        runtime,
      ) as unknown as Promise<never>),
    );
    expect(existsSync(join(cwd, "fresh", "prism.json"))).toBe(true);
  });
});
