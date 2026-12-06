import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import readCheckFile from "./readCheckFile.js";

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A temporary folder, real, removed after the test. */
function temp(name: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `check-read-${name}-`)));
  temps.push(dir);
  return dir;
}

describe("readCheckFile", () => {
  it("reads a regular file inside the workspace", async () => {
    const root = temp("root");
    writeFileSync(join(root, "a.card"), "serves: 2\n");
    expect(await readCheckFile(join(root, "a.card"), root, 100)).toEqual({
      text: "serves: 2\n",
    });
  });

  it("does not follow a link swapped in for the file", async () => {
    // The state a swap leaves behind after the path was checked: the name
    // now a link to a file outside.
    const root = temp("root");
    const outside = temp("outside");
    writeFileSync(join(outside, "secret.card"), "secret");
    symlinkSync(join(outside, "secret.card"), join(root, "a.card"));
    expect(await readCheckFile(join(root, "a.card"), root, 100)).toEqual({
      rule: "path.outside",
      message: "is a link, which is not followed",
    });
  });

  it("refuses a file reached through a folder swapped for a link", async () => {
    // The open follows a link in a folder segment; the descriptor's real path
    // is what is checked.
    const root = temp("root");
    const outside = temp("outside");
    writeFileSync(join(outside, "secret.card"), "secret");
    symlinkSync(outside, join(root, "cards"));
    expect(
      await readCheckFile(join(root, "cards", "secret.card"), root, 100),
    ).toEqual({
      rule: "path.outside",
      message: "resolves outside the workspace",
    });
  });

  it("refuses a pipe at once, without blocking", async () => {
    const root = temp("root");
    execFileSync("mkfifo", [join(root, "a.card")]);
    expect(await readCheckFile(join(root, "a.card"), root, 100)).toEqual({
      rule: "path.not-regular",
      message: "is not a regular file",
    });
  });

  it("does not read a file larger than the bound", async () => {
    const root = temp("root");
    writeFileSync(join(root, "a.card"), "x".repeat(101));
    expect(await readCheckFile(join(root, "a.card"), root, 100)).toEqual({
      rule: "path.too-large",
      message: "is larger than 100 bytes, and was not read",
    });
  });

  it("reads through the path systems without /proc take, when the file is still the one opened", async () => {
    const root = temp("root");
    writeFileSync(join(root, "a.card"), "serves: 2\n");
    const noProc = () => Promise.reject(new Error("no /proc"));
    expect(
      await readCheckFile(join(root, "a.card"), root, 100, noProc),
    ).toEqual({ text: "serves: 2\n" });
  });

  it("refuses on that path a file replaced after it was opened", async () => {
    const root = temp("root");
    writeFileSync(join(root, "a.card"), "serves: 2\n");
    writeFileSync(join(root, "b.card"), "other");
    // Replace the name while the first file is open: device and inode differ.
    const swap = async () => {
      renameSync(join(root, "b.card"), join(root, "a.card"));
      throw new Error("no /proc");
    };
    expect(await readCheckFile(join(root, "a.card"), root, 100, swap)).toEqual({
      rule: "path.outside",
      message: "resolves outside the workspace",
    });
  });

  it("names a file it cannot open by the error's code", async () => {
    const root = temp("root");
    mkdirSync(join(root, "sub"));
    expect(await readCheckFile(join(root, "gone.card"), root, 100)).toEqual({
      rule: "path.unreadable",
      message: "cannot be opened (ENOENT)",
    });
  });
});
