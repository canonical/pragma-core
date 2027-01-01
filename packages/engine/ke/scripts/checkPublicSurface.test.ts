import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import checkPublicSurface from "./checkPublicSurface.js";
import readPublicSurface from "./readPublicSurface.js";
import copyPackage from "./testing/copyPackage.js";
import readSurfaceState from "./testing/readSurfaceState.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** One line of the root barrel that exports exactly one name. */
const EXPORT_LINE =
  'export { default as validateIri } from "./validateIri.js";\n';
const EXPORT_NAME = "validateIri";

/** A copy of what the check reads of this package, removed after each test. */
let copy: string;

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "check-public-surface-"));
  copyPackage(packageDir, copy);
});

afterEach(() => {
  rmSync(copy, { recursive: true });
});

// Each test runs the compiler once or twice over the whole package, which
// takes seconds when the machine is busy with other packages' tests.
describe("checkPublicSurface", { timeout: 60_000 }, () => {
  it("finds no problem in this package: the recorded surface matches the sources", async () => {
    expect(await checkPublicSurface(packageDir)).toEqual([]);
  });

  it("reports the entry file, the line and the name when an export is removed", async () => {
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
    expect(problems.at(0)).toContain("bun run record:surface");
    expect(readSurfaceState(copy)).toEqual(before);
  });

  it("reports a built line past the end of the recorded file when an export is added last", async () => {
    appendFileSync(
      join(copy, "src", "index.ts"),
      "\nexport const zzzAddedLast = 1;\n",
    );

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems.at(0)).toContain(
      "surface/root.txt differs from the sources",
    );
    expect(problems.at(0)).toContain("  recorded: \n  built:    zzzAddedLast");
  });

  it("reports a recorded line past the end of the built text", async () => {
    appendFileSync(join(copy, "surface", "root.txt"), "\n");

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems.at(0)).toContain("  recorded: \n  built:    <end of file>");
  });

  it("reports a recorded file that ends before the built text", async () => {
    const recorded = join(copy, "surface", "root.txt");
    writeFileSync(recorded, readFileSync(recorded, "utf8").slice(0, -1));

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems.at(0)).toContain("  recorded: <end of file>\n  built:    ");
  });

  it("reports an absent file and does not write it", async () => {
    rmSync(join(copy, "surface", "http.txt"));
    const before = readSurfaceState(copy);

    const problems = await checkPublicSurface(copy);

    expect(problems).toEqual([
      "surface/http.txt is absent. Run `bun run record:surface` and commit the file.",
    ]);
    expect(existsSync(join(copy, "surface", "http.txt"))).toBe(false);
    expect(readSurfaceState(copy)).toEqual(before);
  });

  it("reports every file as absent, and creates nothing, when there is no surface directory", async () => {
    const recorded = readdirSync(join(copy, "surface")).sort();
    rmSync(join(copy, "surface"), { recursive: true });

    const problems = await checkPublicSurface(copy);

    expect(problems.map((problem) => problem.split(" ").at(0)).sort()).toEqual(
      recorded.map((name) => `surface/${name}`),
    );
    expect(existsSync(join(copy, "surface"))).toBe(false);
  });

  it("reports a file that matches no entry and leaves it in place", async () => {
    writeFileSync(join(copy, "surface", "gone.txt"), "left behind\n");

    const problems = await checkPublicSurface(copy);

    expect(problems).toEqual([
      "surface/gone.txt matches no entry of the exports map. Run `bun run record:surface` to remove it.",
    ]);
    expect(existsSync(join(copy, "surface", "gone.txt"))).toBe(true);
  });

  it("reports a type that an exported signature newly names and no entry exports", async () => {
    appendFileSync(
      join(copy, "src", "index.ts"),
      "\ninterface NewlyNamed { a: 1 }\nexport declare function aaaFirst(): NewlyNamed;\n",
    );

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(2);
    expect(problems.at(0)).toContain(
      "surface/root.txt differs from the sources",
    );
    expect(problems.at(1)).toContain(
      "surface/unexported-types.txt differs from the sources",
    );
    expect(problems.at(1)).toContain(
      "  built:    NewlyNamed (index.d.ts) <- .: aaaFirst",
    );
  });

  it("reports a changed field of a type that an exported signature names and no entry exports", async () => {
    const index = join(copy, "src", "index.ts");
    const source = readFileSync(index, "utf8");
    const declare = (field: string): string =>
      `${source}\ninterface Unnameable { ${field} }\nexport declare function aaaFirst(): Unnameable;\n`;
    writeFileSync(index, declare("first: string;"));
    for (const [fileName, text] of await readPublicSurface(copy)) {
      writeFileSync(join(copy, "surface", fileName), text);
    }
    expect(await checkPublicSurface(copy)).toEqual([]);
    writeFileSync(index, declare("first: string; second?: number;"));

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems.at(0)).toContain(
      "surface/unexported-types.txt differs from the sources",
    );
    expect(problems.at(0)).toContain("  built:          second?: number;");
  });

  it("reports a changed signature in a module augmentation that an entry loads", async () => {
    const matchers = join(copy, "src", "testing", "registerMatchers.ts");
    const source = readFileSync(matchers, "utf8");
    const signature =
      "toContainBinding(variable: string, value: string): void;";
    expect(source).toContain(signature);
    writeFileSync(
      matchers,
      source.replaceAll(signature, "toContainBinding(variable: string): void;"),
    );

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems.at(0)).toContain(
      "surface/augmentations.txt differs from the sources at line 5:",
    );
    expect(problems.at(0)).toContain(
      "  built:              toContainBinding(variable: string): void;",
    );
  });
});
