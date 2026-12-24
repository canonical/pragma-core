import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import readSurfaceState from "./readSurfaceState.js";

let packageDir: string;

beforeEach(() => {
  packageDir = mkdtempSync(join(tmpdir(), "read-surface-state-"));
  mkdirSync(join(packageDir, "surface"));
});

afterEach(() => {
  rmSync(packageDir, { recursive: true });
});

describe("readSurfaceState", () => {
  it("returns the name, size and write time of each file of surface/", () => {
    const file = join(packageDir, "surface", "root.txt");
    writeFileSync(file, "12345");
    utimesSync(file, 1000, 2000);

    expect(readSurfaceState(packageDir)).toEqual(["root.txt 5 2000000"]);
  });

  it("returns a different state when a file is written again with the same text", () => {
    const file = join(packageDir, "surface", "root.txt");
    writeFileSync(file, "12345");
    utimesSync(file, 1000, 2000);
    const before = readSurfaceState(packageDir);

    writeFileSync(file, "12345");

    expect(readSurfaceState(packageDir)).not.toEqual(before);
  });
});
