import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CHECK_BOUNDS } from "./constants.js";
import gatherCheckFiles from "./gatherCheckFiles.js";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) {
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A temporary folder, real, removed after the test. */
function temp(name: string): string {
  const dir = realpathSync(
    mkdtempSync(join(tmpdir(), `check-gather-${name}-`)),
  );
  temps.push(dir);
  return dir;
}

/** Write each file (relative path → text) under `root`. */
function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** Gather from `targets` under `root`, spelled relative to it. */
async function gather(
  root: string,
  targets: readonly { path: string; folder: boolean }[],
  bounds: Partial<typeof CHECK_BOUNDS> = {},
) {
  const result = await gatherCheckFiles(
    targets.map((t) => ({ ...t, path: join(root, t.path) })),
    [".card"],
    (path) => relative(root, path),
    { ...CHECK_BOUNDS, ...bounds },
  );
  return {
    files: result.files.map((path) => relative(root, path)),
    findings: result.findings,
  };
}

describe("gatherCheckFiles", () => {
  it("gathers matching files in code-unit order, skipping hidden folders, node_modules and links", async () => {
    const root = temp("root");
    const outside = temp("outside");
    write(root, {
      "b/Z.card": "",
      "b/a.card": "",
      "a.card": "",
      "notes.txt": "",
      ".hidden/x.card": "",
      "node_modules/x.card": "",
    });
    write(outside, { "far.card": "" });
    symlinkSync(outside, join(root, "linked"));
    symlinkSync(join(outside, "far.card"), join(root, "far.card"));
    expect(await gather(root, [{ path: ".", folder: true }])).toEqual({
      files: ["a.card", "b/Z.card", "b/a.card"],
      findings: [],
    });
  });

  it("gathers a file named twice, or under two named folders, once", async () => {
    const root = temp("root");
    write(root, { "a/x.card": "" });
    expect(
      await gather(root, [
        { path: "a", folder: true },
        { path: ".", folder: true },
        { path: "a/x.card", folder: false },
      ]),
    ).toEqual({ files: ["a/x.card"], findings: [] });
  });

  it("reports an unreadable folder once and gathers the rest", async () => {
    const root = temp("root");
    write(root, { "locked/x.card": "", "open/y.card": "" });
    chmodSync(join(root, "locked"), 0);
    try {
      expect(await gather(root, [{ path: ".", folder: true }])).toEqual({
        files: ["open/y.card"],
        findings: [
          {
            severity: "failure",
            message: "cannot be read (EACCES)",
            rule: "path.unreadable",
            file: "locked",
          },
        ],
      });
    } finally {
      chmodSync(join(root, "locked"), 0o700);
    }
  });

  it("does not enter a folder below the depth bound", async () => {
    const root = temp("root");
    write(root, { "a/b/c/x.card": "", "a/y.card": "" });
    expect(
      await gather(root, [{ path: ".", folder: true }], { depth: 2 }),
    ).toEqual({
      files: ["a/y.card"],
      findings: [
        {
          severity: "failure",
          message: "is deeper than 2 folders, and was not read",
          rule: "path.too-deep",
          file: "a/b/c",
        },
      ],
    });
  });

  it("stops at the bound on files, saying so once", async () => {
    const root = temp("root");
    write(root, { "a.card": "", "b.card": "", "c.card": "", "d/e.card": "" });
    expect(
      await gather(
        root,
        [
          { path: ".", folder: true },
          { path: "d", folder: true },
        ],
        { files: 2 },
      ),
    ).toEqual({
      files: ["a.card", "b.card"],
      findings: [
        {
          severity: "failure",
          message: "stopped after 2 files; name fewer paths",
          rule: "path.limit",
        },
      ],
    });
  });

  it("stops at the bound on folder entries", async () => {
    const root = temp("root");
    write(root, { "a.card": "", "b.txt": "", "c.txt": "", "d.card": "" });
    const { findings } = await gather(root, [{ path: ".", folder: true }], {
      entries: 2,
    });
    expect(findings).toEqual([
      {
        severity: "failure",
        message: "stopped after 2 folder entries; name fewer paths",
        rule: "path.limit",
      },
    ]);
  });
});
