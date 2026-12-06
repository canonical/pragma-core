/**
 * The project-config evaluation cache, through the shipped entry on node,
 * where the resolve hook records every file the config loads: a hit needs
 * the config AND everything it imports unchanged.
 */

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
});
