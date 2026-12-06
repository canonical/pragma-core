import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { DistributionPackage } from "../../kernel/distribution/index.js";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import resolveCheckerModule from "./resolveCheckerModule.js";

/** A distribution package whose file is this test's folder's `x.ts`. */
const here: DistributionPackage = {
  name: "@example/recipes-cli",
  version: "1.0.0",
  engines: { node: ">=24" },
  url: new URL("./x.ts", import.meta.url).href,
};

/** The servings check with its checker in `module`. */
const named = (module: string) => ({
  ...servingsCheck,
  checker: { module, export: "check" },
});

/** This package's root, which depends on `@canonical/task`. */
const PRISM_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

describe("resolveCheckerModule", () => {
  it("resolves a package the distribution depends on to its import entry", () => {
    const url = resolveCheckerModule(
      named("@canonical/task"),
      here,
      PRISM_ROOT,
    );
    expect(url).toMatch(/^file:\/\/.*task.*\.js$/);
  });

  it("refuses every package when the distribution's root is not found", () => {
    expect(() =>
      resolveCheckerModule(named("@canonical/task"), here, undefined),
    ).toThrow(/is not a dependency of @example\/recipes-cli/);
  });

  it("resolves a ./ path beside the distribution's file", () => {
    expect(resolveCheckerModule(named("./checks/a.js"), here)).toBe(
      pathToFileURL(fileURLToPath(new URL("./checks/a.js", import.meta.url)))
        .href,
    );
  });

  it("refuses a dependency that is not installed", () => {
    const root = mkdtempSync(join(tmpdir(), "checker-root-"));
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ dependencies: { "@example/not-installed": "1.0.0" } }),
      );
      expect(() =>
        resolveCheckerModule(named("@example/not-installed"), here, root),
      ).toThrow(/"@example\/not-installed" is not installed/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a ./ path that leaves the distribution's folder", () => {
    expect(() => resolveCheckerModule(named("./a/../../x.js"), here)).toThrow(
      expect.objectContaining({
        code: "CONFIG_ERROR",
        message: `check servings cannot load its checker: "./a/../../x.js" leaves the distribution's folder.`,
      }),
    );
  });

  it("refuses a package the distribution's package does not depend on", () => {
    expect(() =>
      resolveCheckerModule(named("left-pad"), here, PRISM_ROOT),
    ).toThrow(
      expect.objectContaining({
        code: "CONFIG_ERROR",
        message:
          'check servings cannot load its checker: "left-pad" is not a dependency of @example/recipes-cli.',
      }),
    );
  });
});
