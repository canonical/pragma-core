import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import resolveCheckTargets from "./resolveCheckTargets.js";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A temporary folder, real, removed after the test. */
function temp(name: string): string {
  const dir = realpathSync(
    mkdtempSync(join(tmpdir(), `check-targets-${name}-`)),
  );
  temps.push(dir);
  return dir;
}

describe("resolveCheckTargets", () => {
  it("resolves files and folders to real paths, one value or many", () => {
    const root = temp("root");
    mkdirSync(join(root, "cards"));
    writeFileSync(join(root, "a.card"), "");
    expect(
      resolveCheckTargets(servingsCheck, ["./a.card", "cards/"], root),
    ).toEqual({
      root,
      targets: [
        { path: join(root, "a.card"), folder: false, named: "a.card" },
        { path: join(root, "cards"), folder: true, named: "cards" },
      ],
    });
    expect(
      resolveCheckTargets(servingsCheck, "a.card", root).targets,
    ).toHaveLength(1);
  });

  it.each([
    ["a path outside", "../x.card", "The path must stay inside the workspace."],
    ["a missing path", "gone.card", "Name a file or folder that exists."],
    [
      "a file without a declared ending",
      "notes.txt",
      "Name a file ending in .card, or a folder.",
    ],
    ["a pipe", "pipe.card", "Name a regular file or a folder."],
    [
      "a link out of the workspace",
      "link.card",
      "The path resolves outside the workspace.",
    ],
  ])("refuses %s as a usage error", (_, path, recovery) => {
    const root = temp("root");
    const outside = temp("outside");
    writeFileSync(join(root, "notes.txt"), "");
    writeFileSync(join(outside, "x.card"), "");
    symlinkSync(join(outside, "x.card"), join(root, "link.card"));
    execFileSync("mkfifo", [join(root, "pipe.card")]);
    expect(() => resolveCheckTargets(servingsCheck, [path], root)).toThrow(
      expect.objectContaining({
        code: "INVALID_INPUT",
        recovery: { message: recovery },
      }),
    );
  });

  it("refuses a call naming no path", () => {
    for (const value of [[], undefined]) {
      expect(() =>
        resolveCheckTargets(servingsCheck, value, temp("root")),
      ).toThrow(
        expect.objectContaining({
          code: "INVALID_INPUT",
          message: "check servings needs at least one card.",
        }),
      );
    }
  });

  it("works when the home folder cannot be resolved", () => {
    const root = temp("root");
    writeFileSync(join(root, "a.card"), "");
    const home = process.env.HOME;
    process.env.HOME = join(root, "no-such-home");
    try {
      expect(resolveCheckTargets(servingsCheck, ["a.card"], root).root).toBe(
        root,
      );
    } finally {
      process.env.HOME = home;
    }
  });

  it("refuses the filesystem root, or the home folder itself, as the workspace", () => {
    for (const cwd of ["/", homedir()]) {
      expect(() => resolveCheckTargets(servingsCheck, ["x"], cwd)).toThrow(
        expect.objectContaining({
          code: "INVALID_INPUT",
          message: `check servings will not read the whole filesystem or a whole home folder: the workspace is "${realpathSync(cwd)}".`,
        }),
      );
    }
  });
});
