/** A package root is the nearest ancestor naming the package. */

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { packageRootOf } from "./packageRoot.js";

/** Write `package.json` naming `name` in `dir`, creating it. */
const pkg = (dir: string, name: string): string => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name }));
  return dir;
};

const moduleIn = (dir: string): string =>
  pathToFileURL(join(dir, "src", "entry.js")).href;

describe("packageRootOf (PROTECTED)", () => {
  it("takes the nearest match, not an outer checkout of the same package", () => {
    const outer = pkg(mkdtempSync(join(tmpdir(), "root-")), "@x/cli");
    const inner = pkg(join(outer, "node_modules", "@x", "cli"), "@x/cli");
    expect(packageRootOf(moduleIn(inner), "@x/cli")).toBe(inner);
  });

  it("steps from an emitted dist/ copy to the package above it", () => {
    const root = pkg(mkdtempSync(join(tmpdir(), "root-")), "@x/cli");
    const dist = pkg(join(root, "dist"), "@x/cli");
    expect(packageRootOf(moduleIn(dist), "@x/cli")).toBe(root);
  });

  it("keeps a package that is itself named dist", () => {
    const parent = pkg(mkdtempSync(join(tmpdir(), "root-")), "@x/other");
    const dist = pkg(join(parent, "dist"), "@x/cli");
    expect(packageRootOf(moduleIn(dist), "@x/cli")).toBe(dist);
  });

  it("answers undefined when no ancestor names the package", () => {
    const dir = mkdtempSync(join(tmpdir(), "root-"));
    expect(packageRootOf(moduleIn(dir), "@x/none")).toBeUndefined();
  });
});
