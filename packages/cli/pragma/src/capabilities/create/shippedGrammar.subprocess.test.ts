/**
 * The create grammar over pragma's shipped generators, on the real bin: what
 * only pragma's own leaves can show — their refusal wording, their Missing
 * lists, their flags and their writes. The grammar's machinery is prism's,
 * tested there on the example distribution's generators.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BIN_NAME, CREATE_SURFACE } from "@canonical/prism-cli/testing";
import {
  buildOptionInfo,
  missingExplicitFlags,
} from "@canonical/summon-core/projection";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, "../../..");
const pragmaBin = join(packageRoot, "src/index.ts");
const freshCwd = (): string => mkdtempSync(join(tmpdir(), "pragma-grammar-"));

/**
 * Spawn the real bin non-interactively in a fresh, XDG-isolated cwd, after
 * `seed` has written whatever the leaf needs to already exist there. The
 * global config is seeded so the one-time first-run note stays off stderr.
 */
function run(
  args: readonly string[],
  seed?: (cwd: string) => void,
): {
  status: number | null;
  stdout: string;
  stderr: string;
  cwd: string;
} {
  const cwd = freshCwd();
  seed?.(cwd);
  const configHome = mkdtempSync(join(tmpdir(), "pragma-grammar-cfg-"));
  mkdirSync(join(configHome, BIN_NAME));
  writeFileSync(join(configHome, BIN_NAME, "config.json"), "{}\n");
  const result = spawnSync("bun", [pragmaBin, ...args], {
    cwd,
    encoding: "utf-8",
    input: "",
    env: {
      ...process.env,
      XDG_CONFIG_HOME: configHome,
      XDG_STATE_HOME: mkdtempSync(join(tmpdir(), "pragma-grammar-state-")),
      XDG_CACHE_HOME: mkdtempSync(join(tmpdir(), "pragma-grammar-cache-")),
    },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    cwd,
  };
}

describe("pragma's shipped create grammar (subprocess)", () => {
  it("rejects Relay explicitly for Svelte and omits the GraphQL option", () => {
    const relay = run([
      "create",
      "application",
      "svelte",
      "my-app",
      "--relay",
      "--yes",
    ]);
    expect(relay.status).toBe(2);
    expect(relay.stderr).toContain(
      "Relay is not supported for Svelte applications",
    );
    expect(readdirSync(relay.cwd)).not.toContain("my-app");
    const graphql = run([
      "create",
      "application",
      "svelte",
      "my-app",
      "--graphql",
      "--yes",
    ]);
    expect(graphql.status).toBe(2);
    expect(graphql.stderr).toContain("unknown option '--graphql'");
  }, 60_000);

  it("component/react's default piped refusal is the bare shared line naming its four registered tokens", () => {
    const { status, stderr, cwd } = run(["create", "component", "react"]);
    expect(status).toBe(2);
    expect(stderr).toBe(
      "Refusing to scaffold in a non-interactive run without complete input. " +
        "Pass --yes to accept defaults, --dry-run to preview, or provide every answer as a flag. " +
        "Missing: --component-path, --no-with-styles, --no-with-stories, --no-with-ssr-tests.\n",
    );
    expect(readdirSync(cwd)).toEqual([]);
  }, 60_000);

  // The refusal's own instruction WORKS on every shipped leaf: a leaf may not
  // advertise a completion its own generator then rejects —
  // `application/react` once named `--no-ssr, --no-router` while its guard
  // refused exactly those two.
  const REPLY_VALUES: Record<string, Record<string, string>> = {
    "component/react": { "--component-path": "src/components/Replied" },
    "component/svelte": { "--component-path": "src/lib/Replied" },
    "component/lit": { "--component-path": "src/lib/Replied" },
    package: {
      "--name": "@canonical/replied-lib",
      "--type": "library",
      "--description": "A replied library.",
      "--framework": "none",
    },
    context: {
      "--context-path": "replied-context",
      "--name": "Replied product",
      "--topic": "First topic",
    },
    desk: {
      "--desk-path": "replied-desk",
      "--name": "Replied product",
      "--tabs": "journeys,studio",
    },
    playground: {
      "--playground-path": "replied-playground",
      "--framework": "svelte",
      "--packages": "ds-global,ds-app",
    },
    "application/react": {
      "--app-path": "replied-app",
      "--rendering": "spa",
    },
    "application/svelte": {
      "--app-path": "replied-app",
      "--rendering": "spa",
    },
    page: { "--page-path": "replied/detail", "--framework": "react" },
  };
  // A leaf that adds to an existing application needs that part of it
  // present: `page` refuses to run without its domain's routes.ts.
  const SEEDS: Record<
    string,
    { files: string[]; seed: (cwd: string) => void }
  > = {
    page: {
      files: [
        "src",
        "src/domains",
        "src/domains/replied",
        "src/domains/replied/routes.ts",
      ],
      seed: (cwd) => {
        mkdirSync(join(cwd, "src/domains/replied"), { recursive: true });
        writeFileSync(
          join(cwd, "src/domains/replied/routes.ts"),
          "export default {};\n",
        );
      },
    },
  };
  for (const [commandPath, surface] of Object.entries(CREATE_SURFACE)) {
    it(`${commandPath}: the refusal's own instruction WORKS — its Missing tokens supplied back (+ --dry-run) preview, exit 0`, () => {
      const path = commandPath.split("/");
      const refusal = run(["create", ...path]);
      expect(refusal.status).toBe(2);
      const missing = /Missing: ([^\n]*)\./.exec(refusal.stderr);
      expect(missing, `no Missing list in:\n${refusal.stderr}`).not.toBeNull();
      const tokens = (missing as RegExpExecArray)[1]?.split(", ") ?? [];
      expect(tokens).toEqual(missingExplicitFlags(surface.prompts, {}));
      expect(tokens.length).toBeGreaterThan(0);
      const takesValue = new Map(
        surface.prompts.map((prompt) => {
          const info = buildOptionInfo(prompt);
          return [info.flags.split(" ")[0], info.flags.includes(" ")] as const;
        }),
      );
      const supplied = tokens.flatMap((token) => {
        if (!takesValue.get(token)) return [token];
        const value = REPLY_VALUES[commandPath]?.[token];
        if (value === undefined) {
          throw new Error(`no reply value for ${token} on ${commandPath}`);
        }
        return [token, value];
      });
      const seeded = SEEDS[commandPath];
      const replied = run(
        ["create", ...path, ...supplied, "--dry-run"],
        seeded?.seed,
      );
      expect(replied.stderr).not.toContain("unknown option");
      expect(replied.status, replied.stderr).toBe(0);
      expect(replied.stdout).toContain("Dry-run complete.");
      expect(
        readdirSync(replied.cwd, { recursive: true }).map(String).sort(),
      ).toEqual(seeded?.files ?? []);
    }, 60_000);
  }

  it("a fully explicit non-TTY component/react runs without --yes", () => {
    const { status, cwd } = run([
      "create",
      "component",
      "react",
      "src/components/Widget",
      "--no-with-styles",
      "--no-with-stories",
      "--no-with-ssr-tests",
    ]);
    expect(status).toBe(0);
    expect(readdirSync(join(cwd, "src/components/Widget"))).toContain(
      "Widget.tsx",
    );
  }, 60_000);

  it("component/react's casing rule echoes the offending value, exit 2", () => {
    const { status, stderr, cwd } = run([
      "create",
      "component",
      "react",
      "not-pascal",
      "--yes",
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain(
      'Invalid --component-path "not-pascal": ' +
        "Component name must be in PascalCase",
    );
    expect(readdirSync(cwd)).toEqual([]);
  }, 60_000);
});

describe("the refusal's Missing tokens are REGISTERED flags — every shipped leaf", () => {
  for (const [commandPath, surface] of Object.entries(CREATE_SURFACE)) {
    it(`${commandPath}: missingExplicitFlags({}) names only buildOptionInfo's registered long forms`, () => {
      const registered = surface.prompts.map(
        (prompt) => buildOptionInfo(prompt).flags.split(" ")[0],
      );
      const missing = missingExplicitFlags(surface.prompts, {});
      expect(missing.length).toBeGreaterThan(0);
      for (const token of missing) {
        expect(registered).toContain(token);
      }
    });
  }
});
