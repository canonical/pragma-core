/**
 * A distribution that declares nothing optional still prints only real words.
 * Every optional part of a distribution has an absent branch, and an absent
 * value interpolated into copy prints `undefined`, `[object Object]` or
 * `null` — so every root command, in every format, is run against one and
 * checked for those strings.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const entry = fileURLToPath(
  new URL("../fixtures/minimal/entry.ts", import.meta.url),
);

/** The commands a user can run with no argument, root help included. */
const COMMANDS: readonly (readonly string[])[] = [
  [],
  ["--help"],
  ["--version"],
  ["info"],
  ["version"],
  ["config", "show"],
  ["config", "get", "channel"],
  ["colophon"],
  ["capabilities"],
  ["doctor"],
  ["sources", "status"],
  ["skill", "list"],
  ["prompt", "list"],
  ["ontology", "list"],
  ["setup", "--dry-run", "--global"],
  ...[
    "graph",
    "ontology",
    "doctor",
    "setup",
    "sources",
    "config",
    "info",
    "colophon",
    "upgrade",
    "capabilities",
    "skill",
    "prompt",
    "mcp",
  ].map((noun) => [noun, "--help"]),
];

const FORMATS = ["plain", "llm", "json"] as const;

describe("a distribution with no optional field (PROTECTED)", () => {
  const home = mkdtempSync(join(tmpdir(), "bare-distribution-"));
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, "config"),
    XDG_DATA_HOME: join(home, "data"),
    XDG_STATE_HOME: join(home, "state"),
    XDG_CACHE_HOME: join(home, "cache"),
    NO_COLOR: "1",
    // The registry lookup stays offline: the answer must not depend on it.
    npm_config_registry: "http://127.0.0.1:9",
  };

  for (const args of COMMANDS) {
    for (const format of FORMATS) {
      it(`bare ${[...args, "--format", format].join(" ")} prints no absent value`, () => {
        const result = spawnSync("bun", [entry, ...args, "--format", format], {
          cwd: home,
          env,
          encoding: "utf-8",
          timeout: 30_000,
        });
        const output = `${result.stdout}\n${result.stderr}`;
        expect(result.signal, output).toBeNull();
        expect(output).not.toMatch(/\bundefined\b|\[object /);
        // JSON states an absent value as `null` on purpose; prose never does.
        if (format !== "json") {
          expect(output).not.toMatch(/\bnull\b/);
          // Nor another distribution's words: no domain, and no tier setting
          // where no noun is tier-scoped.
          expect(output).not.toMatch(/design[- ]system|\btiers?\b/i);
        }
      });
    }
  }

  it("does not claim a snapshot it does not ship", () => {
    const result = spawnSync("bun", [entry, "capabilities"], {
      cwd: home,
      env,
      encoding: "utf-8",
      timeout: 30_000,
    });
    expect(result.stdout).toContain("Reads need a built pack");
    expect(result.stdout).not.toMatch(/snapshot shipped/);
  });

  it.each([
    [["sources", "reset", "--help"], /snapshot shipped|shipped snapshot/],
    [["graph", "connect", "--help"], /\btiers?\b/],
  ])("words %j for what it ships", (args, claim) => {
    const result = spawnSync("bun", [entry, ...args], {
      cwd: home,
      env,
      encoding: "utf-8",
      timeout: 30_000,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toMatch(claim);
  });
});
