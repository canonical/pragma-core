import {
  appendFileSync,
  cpSync,
  existsSync,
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
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import checkPublicSurface from "./checkPublicSurface.js";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

/** One line of the root barrel that exports exactly one name. */
const EXPORT_LINE =
  'export { default as validateIri } from "./validateIri.js";\n';
const EXPORT_NAME = "validateIri";

/** A copy of what the check reads of this package, removed after each test. */
let copy: string;

/** Every file under `surface/` of the copy, with its size and write time. */
function surfaceState(): string[] {
  const surfaceDir = join(copy, "surface");
  return readdirSync(surfaceDir).map((name) => {
    const { size, mtimeMs } = statSync(join(surfaceDir, name));
    return `${name} ${size} ${mtimeMs}`;
  });
}

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), "check-public-surface-"));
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
  rmSync(copy, { recursive: true });
});

// Each test runs the compiler once or twice over the whole package, which
// takes seconds when the machine is busy with other packages' tests.
describe("checkPublicSurface", { timeout: 60_000 }, () => {
  it("finds no problem in this package: the recorded surface matches the sources", async () => {
    expect(await checkPublicSurface(packageDir)).toEqual([]);
  });

  it("reports the entry file and the name when an export is removed", async () => {
    const barrel = join(copy, "src", "lib", "index.ts");
    const source = readFileSync(barrel, "utf8");
    expect(source).toContain(EXPORT_LINE);
    writeFileSync(barrel, source.replace(EXPORT_LINE, ""));
    const before = surfaceState();

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("surface/root.txt differs from the sources");
    expect(problems[0]).toContain(`  recorded: ${EXPORT_NAME}`);
    expect(problems[0]).toContain("bun run record:surface");
    expect(surfaceState()).toEqual(before);
  });

  it("reports a built line past the end of the recorded file when an export is added last", async () => {
    appendFileSync(
      join(copy, "src", "index.ts"),
      "\nexport const zzzAddedLast = 1;\n",
    );

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("surface/root.txt differs from the sources");
    expect(problems[0]).toContain("  recorded: \n  built:    zzzAddedLast");
  });

  it("reports a recorded line past the end of the built text", async () => {
    appendFileSync(join(copy, "surface", "root.txt"), "\n");

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("  recorded: \n  built:    <end of file>");
  });

  it("reports a recorded file that ends before the built text", async () => {
    const recorded = join(copy, "surface", "root.txt");
    writeFileSync(recorded, readFileSync(recorded, "utf8").slice(0, -1));

    const problems = await checkPublicSurface(copy);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("  recorded: <end of file>\n  built:    ");
  });

  it("reports an absent file and does not write it", async () => {
    rmSync(join(copy, "surface", "http.txt"));
    const before = surfaceState();

    const problems = await checkPublicSurface(copy);

    expect(problems).toEqual([
      "surface/http.txt is absent. Run `bun run record:surface` and commit the file.",
    ]);
    expect(existsSync(join(copy, "surface", "http.txt"))).toBe(false);
    expect(surfaceState()).toEqual(before);
  });

  it("reports every file as absent, and creates nothing, when there is no surface directory", async () => {
    const recorded = readdirSync(join(copy, "surface")).sort();
    rmSync(join(copy, "surface"), { recursive: true });

    const problems = await checkPublicSurface(copy);

    expect(problems.map((problem) => problem.split(" ")[0]).sort()).toEqual(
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
    expect(problems[0]).toContain("surface/root.txt differs from the sources");
    expect(problems[1]).toContain(
      "surface/unexported-types.txt differs from the sources",
    );
    expect(problems[1]).toContain(
      "  built:    NewlyNamed (index.d.ts) <- .: aaaFirst",
    );
  });
});
