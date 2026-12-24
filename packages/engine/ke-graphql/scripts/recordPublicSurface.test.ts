import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import readPublicSurface from "./readPublicSurface.js";
import copyPackage from "./testing/copyPackage.js";
import readSurfaceState from "./testing/readSurfaceState.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** A copy of what the command reads of this package, removed after the test. */
let copy: string;

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "record-public-surface-"));
  copyPackage(packageDir, copy);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(copy, { recursive: true });
});

// Each test runs the compiler once or twice over the whole package, which
// takes seconds when the machine is busy with other packages' tests.
describe("recordPublicSurface", { timeout: 60_000 }, () => {
  it("replaces surface/ of the current directory with the surface read from its sources", async () => {
    const surfaceDir = join(copy, "surface");
    rmSync(join(surfaceDir, "root.txt"));
    writeFileSync(join(surfaceDir, "http.txt"), "out of date\n");
    writeFileSync(join(surfaceDir, "gone.txt"), "left behind\n");
    const before = readSurfaceState(packageDir);
    vi.spyOn(process, "cwd").mockReturnValue(copy);

    await import("./recordPublicSurface.js");

    const expected = await readPublicSurface(copy);
    expect(readdirSync(surfaceDir).sort()).toEqual([...expected.keys()].sort());
    for (const [fileName, text] of expected) {
      expect(readFileSync(join(surfaceDir, fileName), "utf8")).toBe(text);
    }
    expect(readSurfaceState(packageDir)).toEqual(before);
  });
});
