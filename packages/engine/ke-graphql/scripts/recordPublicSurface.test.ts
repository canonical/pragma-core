import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import readPublicSurface from "./readPublicSurface.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** A copy of what the command reads of this package, removed after the test. */
let copy: string;

/** Every file under `surface/` of this package, with its size and write time. */
function recordedState(): string[] {
  const surfaceDir = join(packageDir, "surface");
  return readdirSync(surfaceDir).map((name) => {
    const { size, mtimeMs } = statSync(join(surfaceDir, name));
    return `${name} ${size} ${mtimeMs}`;
  });
}

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "record-public-surface-"));
  for (const name of [
    "package.json",
    "tsconfig.json",
    "tsconfig.build.json",
    "src",
    "surface",
  ]) {
    cpSync(join(packageDir, name), join(copy, name), { recursive: true });
  }
  symlinkSync(join(packageDir, "node_modules"), join(copy, "node_modules"));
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
    const before = recordedState();
    vi.spyOn(process, "cwd").mockReturnValue(copy);

    await import("./recordPublicSurface.js");

    const expected = await readPublicSurface(copy);
    expect(readdirSync(surfaceDir).sort()).toEqual([...expected.keys()].sort());
    for (const [fileName, text] of expected) {
      expect(readFileSync(join(surfaceDir, fileName), "utf8")).toBe(text);
    }
    expect(recordedState()).toEqual(before);
  });
});
