import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runTask } from "@canonical/task/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  BIN_NAME,
  ENV_PREFIX,
  PROJECT_CONFIG_FILENAME,
} from "../../constants.js";
import type { PragmaError } from "../../kernel/error/PragmaError.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { lockFileName } from "../../kernel/runtime/lockState.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import { makeTarball, type TarEntry } from "../../testing/helpers/tarball.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { PACKAGE_LIMITS } from "./files.js";
import { runAdd, runInit, runRemove, runUpdatePins } from "./runVerbs.js";

const FLAGS: GlobalFlags = { llm: false, format: "plain", verbose: false };

const ttl = (local: string) => `@prefix ex: <https://ex.test/#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:${local} rdfs:label "${local}" .
`;

const tmp = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));

/**
 * A project: a folder holding the project configuration, which declares no
 * packs of its own so the distribution's (remote) ones are not loaded.
 */
function project(): string {
  const dir = tmp("proj-");
  writeFileSync(
    join(dir, PROJECT_CONFIG_FILENAME),
    "export default { packs: [] };\n",
  );
  return dir;
}

/** Write a package folder. */
function writePackage(
  dir: string,
  manifest: Record<string, unknown>,
  local = "thing",
): string {
  mkdirSync(join(dir, "definitions"), { recursive: true });
  writeFileSync(join(dir, "prism.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "definitions", `${local}.ttl`), ttl(local));
  return dir;
}

const rt = (cwd: string) => bootRuntime(FLAGS, cwd);

const add = async (cwd: string, source: string, extra = {}) =>
  runTask(await runAdd({ source, ...extra }, rt(cwd)));

/** Whether a fresh runtime in `cwd` sees `ex:<local>`. */
async function answers(cwd: string, local: string): Promise<boolean> {
  const result = await rt(cwd).query.sparql(
    `SELECT (COUNT(*) AS ?n) WHERE { <https://ex.test/#${local}> ?p ?o }`,
  );
  if (result.type !== "select") {
    throw new Error(`expected select result, got ${result.type}`);
  }
  return Number(result.bindings[0]?.n) > 0;
}

/** The error a promise rejects with. */
async function failure(promise: Promise<unknown>): Promise<PragmaError> {
  try {
    await promise;
  } catch (error) {
    return error as PragmaError;
  }
  throw new Error("expected a failure");
}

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
  })
    .toString()
    .trim();

/**
 * A bare repository holding a package at `packages/terms`, tagged v1.0.0 —
 * inside `project` (a `file://` repository must lie inside the project that
 * adds it), or in its own temporary folder.
 */
function gitRepository(project?: string): {
  url: string;
  bare: string;
  work: string;
} {
  const work = tmp("repo-");
  git(work, ["init", "-q", "-b", "main"]);
  writePackage(
    join(work, "packages", "terms"),
    { name: "terms", version: "1.0.0" },
    "fromGit",
  );
  git(work, ["add", "-A"]);
  git(work, ["commit", "-qm", "one"]);
  git(work, ["tag", "v1.0.0"]);
  const bare = join(
    project === undefined ? tmp("bare-") : mkdtempSync(join(project, "repo-")),
    "terms.git",
  );
  git(work, ["clone", "-q", "--bare", work, bare]);
  return { url: `file://${bare}`, bare, work };
}

const originalCache = process.env.XDG_CACHE_HOME;
const originalData = process.env.XDG_DATA_HOME;
afterEach(() => {
  process.env.XDG_CACHE_HOME = originalCache;
  process.env.XDG_DATA_HOME = originalData;
});

describe("add from a path", () => {
  it("pins the folder by its content, and the graph answers from it", async () => {
    const cwd = project();
    writePackage(
      join(cwd, "vendor", "local"),
      { name: "local", version: "0.1.0" },
      "fromPath",
    );
    const result = await add(cwd, "./vendor/local");
    expect(result.changes).toEqual([
      { name: "local", to: expect.stringMatching(/^sha256-/) },
    ]);
    const lock = JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"));
    expect(lock.packages.local).toEqual({
      version: "0.1.0",
      source: { kind: "path", path: "vendor/local" },
      contentHash: expect.stringMatching(/^sha256-[0-9a-f]{64}$/),
      dependencies: {},
    });
    expect(await answers(cwd, "fromPath")).toBe(true);
  });

  it("refuses a folder without prism.json, saying what to write", async () => {
    const cwd = project();
    mkdirSync(join(cwd, "bare"));
    const error = await failure(add(cwd, "./bare"));
    expect(error.message).toMatch(/has no prism\.json/);
    expect(error.recovery?.message).toMatch(/"name".*"version"/);
  });

  it("refuses outside a project without --global", async () => {
    const error = await failure(add(tmp("noproj-"), "./x"));
    expect(error.message).toMatch(
      new RegExp(`No ${PROJECT_CONFIG_FILENAME.replace(".", "\\.")}`),
    );
  });

  it("stops the build when a locked folder changes, until update moves the pin", async () => {
    const cwd = project();
    const pkg = writePackage(
      join(cwd, "local"),
      { name: "local", version: "0.1.0" },
      "before",
    );
    await add(cwd, "./local");
    writeFileSync(join(pkg, "definitions", "after.ttl"), ttl("after"));
    const error = await failure(buildUpdateTask(rt(cwd)));
    expect(error.message).toMatch(/has changed since it was locked/);
    expect(error.recovery?.cli).toBe(`${BIN_NAME} update local`);
    const moved = await runTask(
      await runUpdatePins({ name: "local" }, rt(cwd)),
    );
    expect(moved.changes).toHaveLength(1);
    expect(await answers(cwd, "after")).toBe(true);
  });

  it("previews without writing anything", async () => {
    const cwd = project();
    const runtime = { ...rt(cwd), mutation: { preview: true } } as ReturnType<
      typeof rt
    >;
    const task = await runAdd({ source: "./missing" }, runtime);
    expect(task).toBeDefined();
    expect(existsSync(join(cwd, lockFileName()))).toBe(false);
  });
});

describe("add from git", () => {
  it("pins a tag of a package inside a repository to its commit", async () => {
    const cwd = project();
    const { url, work } = gitRepository(cwd);
    await add(cwd, url, { tag: "v1.0.0", subpath: "packages/terms" });
    const entry = JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"))
      .packages.terms;
    expect(entry.commit).toBe(git(work, ["rev-parse", "HEAD"]));
    expect(entry.source).toEqual({
      kind: "git",
      url: expect.stringMatching(/^file:repo-[^/]+\/terms\.git$/),
      tag: "v1.0.0",
      subpath: "packages/terms",
    });
    expect(await answers(cwd, "fromGit")).toBe(true);
  });

  it("gives two installs from the same lock the same pack, and needs no network once cached", async () => {
    const first = project();
    const { url, bare } = gitRepository(first);
    await add(first, url, { tag: "v1.0.0", subpath: "packages/terms" });
    const built = readFileSync(join(first, lockFileName()), "utf-8");

    // Another machine: its own cache, the same committed files.
    process.env.XDG_CACHE_HOME = tmp("cache-");
    const again = await runTask(await buildUpdateTask(rt(first)));
    expect(readFileSync(join(first, lockFileName()), "utf-8")).toBe(built);

    process.env.XDG_CACHE_HOME = originalCache;
    const original = await runTask(await buildUpdateTask(rt(first)));
    expect(again.contentHash).toBe(original.contentHash);

    // Offline: the remote is gone, the cached commit still builds.
    rmSync(bare, { recursive: true, force: true });
    const offline = await runTask(await buildUpdateTask(rt(first)));
    expect(offline.contentHash).toBe(original.contentHash);
  });

  it("refuses a URL that begins with - before git runs", async () => {
    const error = await failure(
      add(project(), "-oProxyCommand=touch /tmp/x://h/r"),
    );
    expect(error.code).toBe("INVALID_INPUT");
  });

  it("refuses a subpath that leaves the repository through a link", async () => {
    const cwd = project();
    const work = mkdtempSync(join(cwd, "repo-"));
    git(work, ["init", "-q", "-b", "main"]);
    symlinkSync("/", join(work, "up"));
    git(work, ["add", "-A"]);
    git(work, ["commit", "-qm", "link"]);
    const error = await failure(
      add(cwd, `file://${work}`, { subpath: "up/etc" }),
    );
    expect(error.message).toMatch(/leads outside the repository|has no folder/);
    // Without a subpath the link is in the tree itself, refused before checkout.
    expect((await failure(add(cwd, `file://${work}`))).message).toMatch(
      /up is a symbolic link/,
    );
  });
});

describe("the lock at load", () => {
  it("refuses to read a store built from another lock, and names the fix", async () => {
    const cwd = project();
    writePackage(
      join(cwd, "local"),
      { name: "local", version: "0.1.0" },
      "one",
    );
    await add(cwd, "./local");
    const path = join(cwd, lockFileName());
    writeFileSync(
      path,
      readFileSync(path, "utf-8").replace('"0.1.0"', '"0.1.0" '),
    );
    const error = await failure(rt(cwd).query.sparql("ASK { ?s ?p ?o }"));
    expect(error.code).toBe("STORE_UNAVAILABLE");
    expect(error.message).toMatch(/has changed since the store was built/);
    expect(error.recovery?.cli).toBe(`${BIN_NAME} sources update`);
  });

  it("refuses to read a store whose lock was deleted", async () => {
    const cwd = project();
    writePackage(join(cwd, "local"), { name: "local", version: "0.1.0" });
    await add(cwd, "./local");
    rmSync(join(cwd, lockFileName()));
    const error = await failure(rt(cwd).query.sparql("ASK { ?s ?p ?o }"));
    expect(error.message).toMatch(/was removed since the store was built/);
  });

  it("refuses a hand-edited pin when building", async () => {
    const cwd = project();
    writePackage(join(cwd, "local"), { name: "local", version: "0.1.0" });
    await add(cwd, "./local");
    const path = join(cwd, lockFileName());
    writeFileSync(
      path,
      readFileSync(path, "utf-8").replace(
        /sha256-[0-9a-f]{8}/,
        "sha256-00000000",
      ),
    );
    const error = await failure(buildUpdateTask(rt(cwd)));
    expect(error.message).toMatch(/changed since it was locked/);
  });
});

describe("global packages", () => {
  it("serve commands outside a project, and stay out of every project", async () => {
    process.env.XDG_DATA_HOME = tmp("data-");
    const configDir = join(process.env.XDG_CONFIG_HOME as string, BIN_NAME);
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, "config.json"),
      JSON.stringify({ packs: [] }),
    );
    const outside = tmp("outside-");
    writePackage(join(outside, "g"), { name: "g", version: "1.0.0" }, "global");
    const result = await runTask(
      await runAdd({ source: "./g", global: true }, rt(outside)),
    );
    expect(result.scope).toBe("global");
    expect(result.lockPath).toBe(
      join(process.env.XDG_DATA_HOME, BIN_NAME, lockFileName()),
    );
    expect(await answers(tmp("elsewhere-"), "global")).toBe(true);

    const inside = project();
    writePackage(
      join(inside, "p"),
      { name: "p", version: "1.0.0" },
      "projectOnly",
    );
    await add(inside, "./p");
    expect(await answers(inside, "global")).toBe(false);
    expect(await answers(inside, "projectOnly")).toBe(true);
    rmSync(configDir, { recursive: true, force: true });
  });
});

describe("dependencies and remove", () => {
  it("refuses a missing dependency, then accepts it once added; remove refuses a needed package", async () => {
    const cwd = project();
    writePackage(join(cwd, "base"), { name: "base", version: "1.2.0" }, "base");
    writePackage(
      join(cwd, "top"),
      { name: "top", version: "1.0.0", dependencies: { base: "^1.0.0" } },
      "top",
    );
    expect((await failure(add(cwd, "./top"))).message).toMatch(
      /top depends on base \^1.0.0, which is not added/,
    );
    await add(cwd, "./base");
    await add(cwd, "./top");
    const error = await failure(runRemove({ name: "base" }, rt(cwd)));
    expect(error.message).toMatch(/top depends on it/);
    await runTask(await runRemove({ name: "top" }, rt(cwd)));
    const removed = await runTask(await runRemove({ name: "base" }, rt(cwd)));
    expect(removed.changes).toEqual([
      { name: "base", from: expect.any(String) },
    ]);
    // The last package gone, the lock goes with it.
    expect(existsSync(join(cwd, lockFileName()))).toBe(false);
  });

  it("refuses a cycle a package's manifest introduces", async () => {
    const cwd = project();
    writePackage(join(cwd, "a"), { name: "a", version: "1.0.0" }, "a");
    writePackage(
      join(cwd, "b"),
      { name: "b", version: "1.0.0", dependencies: { a: "*" } },
      "b",
    );
    await add(cwd, "./a");
    await add(cwd, "./b");
    writePackage(
      join(cwd, "a"),
      { name: "a", version: "1.0.0", dependencies: { b: "*" } },
      "a",
    );
    expect(
      (await failure(runUpdatePins({ all: true }, rt(cwd)))).message,
    ).toMatch(/cycle: a → b → a/);
  });
});

describe("hostile packages", () => {
  it("refuses a path source that is a link out of the project", async () => {
    const cwd = project();
    const outside = writePackage(tmp("outside-"), {
      name: "out",
      version: "1.0.0",
    });
    symlinkSync(outside, join(cwd, "linked"));
    expect((await failure(add(cwd, "./linked"))).message).toMatch(
      /lies outside the project/,
    );
  });

  it("refuses a folder that leads outside the package", async () => {
    const cwd = project();
    const pkg = join(cwd, "pkg");
    mkdirSync(pkg);
    writeFileSync(
      join(pkg, "prism.json"),
      JSON.stringify({ name: "p", version: "1.0.0" }),
    );
    symlinkSync(tmp("secrets-"), join(pkg, "data"));
    expect((await failure(add(cwd, "./pkg"))).message).toMatch(
      /"data" folder data leads outside the package/,
    );
    writeFileSync(
      join(pkg, "prism.json"),
      JSON.stringify({ name: "p", version: "1.0.0", data: "../x" }),
    );
    expect((await failure(add(cwd, "./pkg"))).message).toMatch(
      /must stay inside the package/,
    );
  });

  it("refuses a link inside a package folder", async () => {
    const cwd = project();
    const pkg = writePackage(join(cwd, "pkg"), { name: "p", version: "1.0.0" });
    symlinkSync("/etc/hostname", join(pkg, "definitions", "x.ttl"));
    expect((await failure(add(cwd, "./pkg"))).message).toMatch(
      /is a symbolic link/,
    );
  });

  it("refuses a huge file without reading it", async () => {
    const cwd = project();
    const pkg = writePackage(join(cwd, "pkg"), { name: "p", version: "1.0.0" });
    const huge = join(pkg, "definitions", "huge.ttl");
    writeFileSync(huge, "");
    truncateSync(huge, PACKAGE_LIMITS.maxFileBytes + 1);
    expect((await failure(add(cwd, "./pkg"))).message).toMatch(
      /over the .*-byte limit for one file/,
    );
  });

  it("refuses a manifest with unknown keys, wrong types, or a path for a name", async () => {
    const cwd = project();
    const pkg = writePackage(join(cwd, "pkg"), {
      name: "../../etc",
      version: 1,
      install: "x",
    });
    const message = (await failure(add(cwd, "./pkg"))).message;
    expect(message).toMatch(/"install" is not a manifest key/);
    expect(message).toMatch(/is not a package name/);
    expect(message).toMatch(/"version" must be a string/);
    expect(pkg).toBeDefined();
  });
});

describe("add from npm", () => {
  const files = new Map<string, Buffer>();
  let server: Server;
  let registry = "";

  const publish = (
    name: string,
    version: string,
    entries: TarEntry[],
    integrity?: string,
  ) => {
    const tarball = makeTarball(entries);
    const file = `/${name}/-/${name}-${version}.tgz`;
    files.set(file, tarball);
    const sri = `sha512-${createHash("sha512").update(tarball).digest("base64")}`;
    files.set(
      `/${name}`,
      Buffer.from(
        JSON.stringify({
          "dist-tags": { latest: version },
          versions: {
            [version]: {
              dist: {
                tarball: `${registry}${file}`,
                integrity: integrity ?? sri,
              },
            },
          },
        }),
      ),
    );
  };
  const manifest = (name: string, version: string) =>
    ({
      name: "package/prism.json",
      content: JSON.stringify({ name, version }),
    }) as TarEntry;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const body = files.get(request.url ?? "");
      response.statusCode = body === undefined ? 404 : 200;
      response.end(body);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address() as { port: number };
    registry = `http://127.0.0.1:${address.port}`;
    process.env[`${ENV_PREFIX}_NPM_REGISTRY`] = registry;
  });
  afterAll(async () => {
    delete process.env[`${ENV_PREFIX}_NPM_REGISTRY`];
    await new Promise((done) => server.close(done));
  });

  it("pins the version and integrity, unpacking without running anything", async () => {
    publish("npmterms", "1.4.0", [
      manifest("npmterms", "1.4.0"),
      { name: "package/definitions/a.ttl", content: ttl("fromNpm") },
      {
        name: "package/package.json",
        content: JSON.stringify({ scripts: { postinstall: "touch pwned" } }),
      },
    ]);
    const cwd = project();
    await add(cwd, "npm:npmterms@^1.0.0");
    const entry = JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"))
      .packages.npmterms;
    expect(entry).toMatchObject({
      version: "1.4.0",
      integrity: expect.stringMatching(/^sha512-/),
    });
    expect(await answers(cwd, "fromNpm")).toBe(true);
    expect(existsSync(join(cwd, "pwned"))).toBe(false);
  });

  it("refuses a tarball that does not match its integrity", async () => {
    publish(
      "tampered",
      "1.0.0",
      [manifest("tampered", "1.0.0")],
      `sha512-${"A".repeat(86)}==`,
    );
    expect((await failure(add(project(), "npm:tampered"))).message).toMatch(
      /does not match its integrity/,
    );
  });

  it("refuses a tarball with ../ entries or a link entry", async () => {
    publish("climb", "1.0.0", [
      manifest("climb", "1.0.0"),
      { name: "package/../../evil", content: "x" },
    ]);
    expect((await failure(add(project(), "npm:climb"))).message).toMatch(
      /climbs out/,
    );
    publish("linky", "1.0.0", [
      manifest("linky", "1.0.0"),
      { name: "package/data", type: "2", linkname: "/etc" },
    ]);
    expect((await failure(add(project(), "npm:linky"))).message).toMatch(
      /symbolic link/,
    );
  });

  it("names a version that does not exist", async () => {
    publish("old", "1.0.0", [manifest("old", "1.0.0")]);
    expect((await failure(add(project(), "npm:old@^2.0.0"))).message).toMatch(
      /no version matching \^2\.0\.0/,
    );
  });
  it("moves an npm pin on update, and refuses registry answers it cannot trust", async () => {
    publish("moving", "1.0.0", [
      manifest("moving", "1.0.0"),
      { name: "package/definitions/a.ttl", content: ttl("movingOne") },
    ]);
    const cwd = project();
    await add(cwd, "npm:moving@^1.0.0");
    publish("moving", "1.1.0", [
      manifest("moving", "1.1.0"),
      { name: "package/definitions/a.ttl", content: ttl("movingTwo") },
    ]);
    const moved = await runTask(await runUpdatePins({ all: true }, rt(cwd)));
    expect(moved.changes).toEqual([
      { name: "moving", from: "1.0.0", to: "1.1.0" },
    ]);
    expect(await answers(cwd, "movingTwo")).toBe(true);

    expect((await failure(add(project(), "npm:absent"))).message).toMatch(
      /answered 404/,
    );
    files.set("/notjson", Buffer.from("<html>"));
    expect((await failure(add(project(), "npm:notjson"))).message).toMatch(
      /did not answer with JSON/,
    );
    files.set(
      "/elsewhere",
      Buffer.from(
        JSON.stringify({
          "dist-tags": { latest: "1.0.0" },
          versions: {
            "1.0.0": {
              dist: {
                tarball: "https://evil.test/x.tgz",
                integrity: `sha512-${"A".repeat(86)}==`,
              },
            },
          },
        }),
      ),
    );
    expect((await failure(add(project(), "npm:elsewhere"))).message).toMatch(
      /is not served by the registry/,
    );
    files.set(
      "/nosri",
      Buffer.from(
        JSON.stringify({
          "dist-tags": { latest: "1.0.0" },
          versions: {
            "1.0.0": { dist: { tarball: `${registry}/x.tgz`, shasum: "abc" } },
          },
        }),
      ),
    );
    expect((await failure(add(project(), "npm:nosri"))).message).toMatch(
      /no sha512 integrity/,
    );
    publish("mismatch", "2.0.0", [manifest("mismatch", "1.0.0")]);
    expect(
      (await failure(add(project(), "npm:mismatch@2.0.0"))).message,
    ).toMatch(/is version 1.0.0 in its prism\.json, and npm publishes 2\.0\.0/);
  });
});

describe("packs the configuration declares", () => {
  it("are pinned in the lock too, and only update moves them", async () => {
    const cwd = tmp("proj-");
    const pack = join(cwd, "pack");
    mkdirSync(join(pack, "data"), { recursive: true });
    writeFileSync(join(pack, "data", "p.ttl"), ttl("fromConfig"));
    const declare = (source: string) =>
      writeFileSync(
        join(cwd, PROJECT_CONFIG_FILENAME),
        `export default { packs: [{ name: "conf-pack", source: "${source}" }] };\n`,
      );
    declare(`file://${pack}`);
    writePackage(
      join(cwd, "local"),
      { name: "local", version: "1.0.0" },
      "local",
    );
    await add(cwd, "./local");
    const lock = () =>
      JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"));
    expect(lock().configPacks["conf-pack"]).toEqual({
      source: `file://${pack}`,
      contentHash: expect.stringMatching(/^sha256-/),
    });
    expect(await answers(cwd, "fromConfig")).toBe(true);

    writeFileSync(join(pack, "data", "p.ttl"), ttl("changed"));
    expect((await failure(buildUpdateTask(rt(cwd)))).message).toMatch(
      /no longer has the content the lock pins/,
    );
    await runTask(await runUpdatePins({ name: "conf-pack" }, rt(cwd)));
    expect(await answers(cwd, "changed")).toBe(true);

    declare(`file://${join(cwd, "local")}`);
    expect((await failure(buildUpdateTask(rt(cwd)))).message).toMatch(
      /the lock pins it from/,
    );
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      "export default { packs: [] };\n",
    );
    expect((await failure(buildUpdateTask(rt(cwd)))).message).toMatch(
      /no longer declares/,
    );
    await runTask(await runUpdatePins({ all: true }, rt(cwd)));
    expect(lock().configPacks).toEqual({});
  });

  it("pins a git pack to its commit", async () => {
    const { url, work } = gitRepository();
    const cwd = tmp("proj-");
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      `export default { packs: [{ name: "git-pack", source: "git+${url}#main:packages/terms" }] };\n`,
    );
    await runTask(await runUpdatePins({ all: true }, rt(cwd)));
    const pin = JSON.parse(readFileSync(join(cwd, lockFileName()), "utf-8"))
      .configPacks["git-pack"];
    expect(pin.commit).toBe(git(work, ["rev-parse", "HEAD"]));
    expect(await answers(cwd, "fromGit")).toBe(true);
  });
});

describe("lock edits the verbs refuse", () => {
  it("names what is wrong", async () => {
    const cwd = project();
    writePackage(join(cwd, "local"), { name: "local", version: "1.0.0" });
    await add(cwd, "./local");
    expect((await failure(add(cwd, "./local"))).message).toMatch(
      /already added/,
    );
    expect(
      (await failure(runRemove({ name: "nope" }, rt(cwd)))).message,
    ).toMatch(/added: local/);
    expect(
      (await failure(runUpdatePins({ name: "nope" }, rt(cwd)))).message,
    ).toMatch(/No package or pack named nope/);
    writeFileSync(
      join(cwd, "local", "prism.json"),
      JSON.stringify({ name: "renamed", version: "1.0.0" }),
    );
    expect(
      (await failure(runUpdatePins({ name: "local" }, rt(cwd)))).message,
    ).toMatch(/now holds the package renamed/);
  });
});

describe("init", () => {
  it("writes prism.json and the three folders, and refuses to overwrite", async () => {
    const cwd = tmp("init-");
    const result = await runTask(await runInit({ dir: "my-terms" }, rt(cwd)));
    expect(result.name).toBe("my-terms");
    expect(
      JSON.parse(readFileSync(join(cwd, "my-terms", "prism.json"), "utf-8")),
    ).toEqual({
      name: "my-terms",
      version: "0.1.0",
      definitions: "definitions",
      data: "data",
      skills: "skills",
      dependencies: {},
    });
    for (const folder of ["definitions", "data", "skills"]) {
      expect(existsSync(join(cwd, "my-terms", folder))).toBe(true);
    }
    expect(
      (await failure(runInit({ dir: "my-terms" }, rt(cwd)))).message,
    ).toMatch(/already has a prism\.json/);
    expect((await failure(runInit({ dir: "Bad Name" }, rt(cwd)))).code).toBe(
      "INVALID_INPUT",
    );
  });
});

describe("git pins", () => {
  it("follow a branch on update, and refetch a locked commit missing from the cache", async () => {
    const cwd = project();
    const { url, work, bare } = gitRepository(cwd);
    await add(cwd, url, { branch: "main", subpath: "packages/terms" });
    writeFileSync(
      join(work, "packages", "terms", "definitions", "next.ttl"),
      ttl("nextCommit"),
    );
    git(work, ["add", "-A"]);
    git(work, ["commit", "-qm", "two"]);
    git(work, ["push", "-q", bare, "main"]);
    const moved = await runTask(
      await runUpdatePins({ name: "terms" }, rt(cwd)),
    );
    expect(moved.changes[0]?.to).toBe(
      git(work, ["rev-parse", "HEAD"]).slice(0, 12),
    );
    expect(await answers(cwd, "nextCommit")).toBe(true);

    process.env.XDG_CACHE_HOME = tmp("cold-");
    await runTask(await buildUpdateTask(rt(cwd)));
    expect(await answers(cwd, "nextCommit")).toBe(true);
  });

  it("names an unreachable remote and a missing subpath", async () => {
    const cwd = project();
    mkdirSync(join(cwd, "empty.git"));
    const missing = await failure(add(cwd, `file://${join(cwd, "empty.git")}`));
    expect(missing.message).toMatch(
      /Cannot fetch file:\/\/.*empty\.git at HEAD/,
    );
    const { url } = gitRepository(cwd);
    expect(
      (await failure(add(cwd, url, { subpath: "no/such" }))).message,
    ).toMatch(/has no folder no\/such/);
  });
});
