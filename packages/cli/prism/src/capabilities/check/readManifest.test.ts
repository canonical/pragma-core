import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readManifest } from "./readManifest.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

/** A package root holding `prism.json` with `content`, and `folders`. */
function root(content?: string, folders: readonly string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "manifest-"));
  roots.push(dir);
  if (content !== undefined) writeFileSync(join(dir, "prism.json"), content);
  for (const folder of folders) mkdirSync(join(dir, folder));
  return dir;
}

describe("readManifest", () => {
  it("says a package without one has none", () => {
    expect(readManifest(root())).toEqual({ kind: "absent" });
  });

  it("accepts the six keys, with the folders they name", () => {
    const manifest = JSON.stringify({
      name: "x",
      version: "0.1.0",
      definitions: "definitions",
      data: "data",
      skills: "skills",
      dependencies: { y: "1.0.0" },
    });
    expect(
      readManifest(root(manifest, ["definitions", "data", "skills"])),
    ).toEqual({ kind: "read", problems: [] });
  });

  it.each([
    ["{", /is not JSON/],
    ["[]", /is not an object/],
    ['{"name": 1}', /"name" is not a string/],
    ['{"dependencies": ["y"]}', /"dependencies" is not an object/],
    ['{"dependencies": {"y": 1}}', /"dependencies" is not an object/],
  ])("reports %s", (content, problem) => {
    const reading = readManifest(root(content));
    expect(reading.kind).toBe("read");
    expect(reading.kind === "read" && reading.problems[0]).toMatch(problem);
  });
});
