/**
 * The project-config evaluation cache, through the shipped entry on node,
 * where the resolve hook records every file the config loads: a hit needs
 * the config AND everything it imports unchanged.
 */

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli } from "../../testing/helpers/runCli.js";

/** A bare-prism project whose config takes its channel from `./channel.ts`. */
function project(channel: string): {
  cwd: string;
  env: Record<string, string>;
} {
  const cwd = mkdtempSync(join(tmpdir(), "eval-cache-"));
  writeFileSync(join(cwd, ".git"), "");
  writeFileSync(
    join(cwd, "channel.ts"),
    `export const channel = "${channel}";\n`,
  );
  writeFileSync(
    join(cwd, "prism.config.ts"),
    'import { channel } from "./channel.ts";\nexport default { channel };\n',
  );
  return { cwd, env: { XDG_STATE_HOME: join(cwd, ".state") } };
}

const channelOf = (cwd: string, env: Record<string, string>): string =>
  runCli(["config", "get", "channel"], {
    cwd,
    env,
    mode: "shipped",
  }).stdout.trim();

const cacheDir = (cwd: string): string =>
  join(cwd, ".state", "prism", "config-cache");

describe("the evaluation cache tracks what the config imports (PROTECTED)", () => {
  it("records the config and its imports, and serves a hit while they are unchanged", () => {
    const { cwd, env } = project("normal");
    expect(channelOf(cwd, env)).toBe("normal");
    const [name] = readdirSync(cacheDir(cwd));
    const file = join(cacheDir(cwd), name as string);
    const entry = JSON.parse(readFileSync(file, "utf-8"));
    expect(entry.files.map((f: { path: string }) => f.path).sort()).toEqual(
      [join(cwd, "channel.ts"), join(cwd, "prism.config.ts")].sort(),
    );
    // Tamper the cached value: a hit must answer from it.
    writeFileSync(
      file,
      JSON.stringify({ ...entry, config: { channel: "experimental" } }),
    );
    expect(channelOf(cwd, env)).toBe("experimental");
  });

  it("misses once an imported file changes, though the config did not", () => {
    const { cwd, env } = project("normal");
    expect(channelOf(cwd, env)).toBe("normal");
    writeFileSync(
      join(cwd, "channel.ts"),
      'export const channel = "experimental"; // edited\n',
    );
    expect(channelOf(cwd, env)).toBe("experimental");
  });

  it("misses on a change of content alone, size and mtime kept", () => {
    const { cwd, env } = project("normal");
    expect(channelOf(cwd, env)).toBe("normal");
    const file = join(cwd, "channel.ts");
    const { atime, mtime } = statSync(file);
    // "normal" and "Normal" are the same length; the mtime is put back.
    const before = readFileSync(file);
    writeFileSync(file, before.toString().replace("normal", "Normal"));
    utimesSync(file, atime, mtime);
    expect(readFileSync(file).length).toBe(before.length);
    // An invalid channel now: a miss re-evaluates and refuses it.
    const result = runCli(["config", "get", "channel"], {
      cwd,
      env,
      mode: "shipped",
    });
    expect(result.exitCode).not.toBe(0);
  });

  it("records a story module installed from a package, and misses when it changes", () => {
    const { cwd, env } = project("normal");
    const pkg = join(cwd, "node_modules", "@x", "channel");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      join(pkg, "package.json"),
      JSON.stringify({
        name: "@x/channel",
        type: "module",
        exports: "./index.js",
      }),
    );
    writeFileSync(join(pkg, "index.js"), 'export const channel = "normal";\n');
    writeFileSync(
      join(cwd, "prism.config.ts"),
      'import { channel } from "@x/channel";\nexport default { channel };\n',
    );
    expect(channelOf(cwd, env)).toBe("normal");
    const [name] = readdirSync(cacheDir(cwd));
    const entry = JSON.parse(
      readFileSync(join(cacheDir(cwd), name as string), "utf-8"),
    );
    expect(entry.files.map((f: { path: string }) => f.path)).toContain(
      join(pkg, "index.js"),
    );
    writeFileSync(
      join(pkg, "index.js"),
      'export const channel = "experimental";\n',
    );
    expect(channelOf(cwd, env)).toBe("experimental");
  });

  it("re-validates a hit, keeps the cache private, and never reads a symlink", () => {
    const { cwd, env } = project("normal");
    expect(channelOf(cwd, env)).toBe("normal");
    const dir = cacheDir(cwd);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    const [name] = readdirSync(dir);
    const file = join(dir, name as string);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const entry = JSON.parse(readFileSync(file, "utf-8"));
    // An entry the validator refuses is not served: the config is evaluated.
    writeFileSync(file, JSON.stringify({ ...entry, config: { channel: 42 } }));
    expect(channelOf(cwd, env)).toBe("normal");
    // A symlinked entry is not read either.
    const elsewhere = join(mkdtempSync(join(tmpdir(), "elsewhere-")), "x.json");
    writeFileSync(
      elsewhere,
      JSON.stringify({ ...entry, config: { channel: "experimental" } }),
    );
    rmSync(file);
    symlinkSync(elsewhere, file);
    expect(channelOf(cwd, env)).toBe("normal");
  });

  it("evaluates fresh when the bypass is set", () => {
    const { cwd, env } = project("normal");
    expect(channelOf(cwd, env)).toBe("normal");
    const [name] = readdirSync(cacheDir(cwd));
    const file = join(cacheDir(cwd), name as string);
    const entry = JSON.parse(readFileSync(file, "utf-8"));
    writeFileSync(
      file,
      JSON.stringify({ ...entry, config: { channel: "experimental" } }),
    );
    expect(channelOf(cwd, env)).toBe("experimental");
    expect(channelOf(cwd, { ...env, PRISM_NO_CONFIG_CACHE: "1" })).toBe(
      "normal",
    );
  });
});
