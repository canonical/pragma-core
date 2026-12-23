/**
 * The design-tokens build imports `@canonical/terrazzo-plugin-css` by name, so
 * Node resolves the plugin from this package. From 2.11.0 Terrazzo loads the
 * config with a native dynamic import instead of vite-node, and Node honours
 * `exports` and `main` but not the bundler-only `module` field. A plugin that
 * declared only `module` therefore resolved to `index.js` at the package root,
 * and the build failed before a single token was read.
 *
 * This guard reads the manifest rather than building, so it runs with the test
 * suite and names the missing field instead of surfacing later as a build
 * error in a package the change did not touch.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PLUGIN = join(import.meta.dirname, "../../plugin");

/** @note reads from disk. */
const manifest = JSON.parse(
  readFileSync(join(PLUGIN, "package.json"), "utf8"),
) as {
  main?: string;
  exports?: Record<string, string | Record<string, string>>;
};

/** The target Node's ESM resolver picks for the package root. */
const entry = (): string | undefined => {
  const root = manifest.exports?.["."];
  if (typeof root === "string") return root;
  return root?.import ?? root?.default;
};

describe("the terrazzo plugin is resolvable by package name", () => {
  it("declares an entry point Node's ESM resolver honours", () => {
    const target = (entry() ?? manifest.main)?.replace(/^\.\//, "");
    expect(target).toBe("dist/esm/index.js");
  });
});
