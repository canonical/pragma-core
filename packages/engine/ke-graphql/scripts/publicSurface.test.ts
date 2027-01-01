import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import checkPublicSurface from "../../ke/scripts/checkPublicSurface.js";
import copyPackage from "../../ke/scripts/testing/copyPackage.js";
import readSurfaceState from "../../ke/scripts/testing/readSurfaceState.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** One line of the root barrel that exports exactly one name. */
const EXPORT_LINE = "  compileFromExtraction,\n";
const EXPORT_NAME = "compileFromExtraction";

/** A copy of what the check reads of this package, removed after each test. */
let copy: string;

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "public-surface-"));
  copyPackage(packageDir, copy);
});

afterEach(() => {
  rmSync(copy, { recursive: true });
});

// The check is the one `@canonical/ke` holds and tests in its `scripts/`
// directory. Each test runs the compiler over the whole package, which takes
// seconds when the machine is busy with other packages' tests.
describe("the recorded public surface", { timeout: 60_000 }, () => {
  it("matches the sources of this package", async () => {
    expect(await checkPublicSurface(packageDir)).toEqual([]);
  });

  it("has no type that a caller receives and cannot name", () => {
    const recorded = readFileSync(
      join(packageDir, "surface", "unexported-types.txt"),
      "utf8",
    );
    expect(recorded).toBe("");
  });

  it("no longer matches when an export is removed, and is not rewritten", async () => {
    const barrel = join(copy, "src", "lib", "index.ts");
    const source = readFileSync(barrel, "utf8");
    expect(source).toContain(EXPORT_LINE);
    writeFileSync(barrel, source.replace(EXPORT_LINE, ""));
    const before = readSurfaceState(copy);

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    const recorded = readFileSync(join(copy, "surface", "root.txt"), "utf8");
    const line = recorded.split("\n").indexOf(EXPORT_NAME) + 1;
    expect(line).toBeGreaterThan(1);
    expect(problems.at(0)).toContain(
      `surface/root.txt differs from the sources at line ${line}:\n  recorded: ${EXPORT_NAME}\n`,
    );
    expect(readSurfaceState(copy)).toEqual(before);
  });
});
