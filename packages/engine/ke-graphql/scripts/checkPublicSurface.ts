import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import readPublicSurface from "./readPublicSurface.js";

/**
 * Compares the recorded public surface of the package in `packageDir`, the
 * files of its `surface/` directory, with the one read from its sources by
 * `readPublicSurface`. It reads only: nothing is created, changed or removed
 * under `surface/`. The files are written by `bun run record:surface`.
 *
 * `@canonical/ke` and `@canonical/ke-graphql` each carry this same file.
 *
 * @param packageDir - Absolute path of the package directory.
 * @returns One message per problem: an expected file that is absent, a file
 *   whose text differs (with the first differing line), a file that
 *   corresponds to no entry. An empty array when `surface/` matches.
 * @throws When `readPublicSurface` throws.
 */
export default async function checkPublicSurface(
  packageDir: string,
): Promise<string[]> {
  const surfaceDir = join(packageDir, "surface");
  const expected = await readPublicSurface(packageDir);
  const recorded = existsSync(surfaceDir) ? readdirSync(surfaceDir).sort() : [];
  const problems: string[] = [];
  for (const [fileName, built] of expected) {
    if (!recorded.includes(fileName)) {
      problems.push(
        `surface/${fileName} is absent. Run \`bun run record:surface\` and commit the file.`,
      );
      continue;
    }
    const text = readFileSync(join(surfaceDir, fileName), "utf8");
    if (text !== built) {
      const recordedLines = text.split("\n");
      const builtLines = built.split("\n");
      const at = builtLines.findIndex(
        (line, index) => line !== recordedLines.at(index),
      );
      // When every built line matches, the recorded file only has more lines.
      const index = at === -1 ? builtLines.length : at;
      problems.push(
        [
          `surface/${fileName} differs from the sources at line ${index + 1}:`,
          `  recorded: ${recordedLines.at(index) ?? "<end of file>"}`,
          `  built:    ${builtLines.at(index) ?? "<end of file>"}`,
          "If the change is intended, run `bun run record:surface` and commit the difference.",
        ].join("\n"),
      );
    }
  }
  for (const fileName of recorded) {
    if (!expected.has(fileName)) {
      problems.push(
        `surface/${fileName} matches no entry of the exports map. Run \`bun run record:surface\` to remove it.`,
      );
    }
  }
  return problems;
}
