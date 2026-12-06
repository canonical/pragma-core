import { opendir } from "node:fs/promises";
import { join } from "node:path";
import { CHECK_RULES } from "./constants.js";
import type { CheckBounds, CheckFinding, GatheredFiles } from "./types.js";

/** Compare two names by code unit, the same in every locale. */
const byCodeUnit = (a: string, b: string): number =>
  Number(a > b) - Number(a < b);

/**
 * Gather the files a declared check reads from the targets it was named:
 * a file stands for itself, a folder for every file beneath it whose name has
 * one of `endings`. A link is never followed at any level, hidden folders
 * and `node_modules` are not entered, and a folder below `bounds.depth` is
 * reported instead of entered. A folder that cannot be read is one finding;
 * everything else is still gathered. Gathering stops, with a finding, after
 * `bounds.entries` folder entries or `bounds.files` files. A file named twice,
 * or under two named folders, is gathered once.
 *
 * @param targets - Each named path, real and absolute, with its kind.
 * @param endings - The endings a file in a folder must have.
 * @param spell - Spells an absolute path as findings name it.
 * @param bounds - The bounds it stops at.
 * @returns The files, sorted, and the findings.
 * @note Impure — reads folders.
 */
export default async function gatherCheckFiles(
  targets: readonly { readonly path: string; readonly folder: boolean }[],
  endings: readonly string[],
  spell: (path: string) => string,
  bounds: Pick<CheckBounds, "depth" | "entries" | "files">,
): Promise<GatheredFiles> {
  const files = new Set<string>();
  const findings: CheckFinding[] = [];
  let entries = 0;
  let stopped = false;

  // Called at most once: every loop that could reach a bound checks
  // `stopped` first.
  const stop = (what: string): void => {
    stopped = true;
    findings.push({
      severity: "failure",
      message: `stopped after ${what}; name fewer paths`,
      rule: CHECK_RULES.limit,
    });
  };
  const add = (path: string): void => {
    if (files.has(path)) return;
    if (files.size >= bounds.files) {
      stop(`${bounds.files} files`);
      return;
    }
    files.add(path);
  };

  const walk = async (folder: string, depth: number): Promise<void> => {
    if (depth > bounds.depth) {
      findings.push({
        severity: "failure",
        message: `is deeper than ${bounds.depth} folders, and was not read`,
        rule: CHECK_RULES.tooDeep,
        file: spell(folder),
      });
      return;
    }
    const names: { name: string; folder: boolean }[] = [];
    try {
      for await (const entry of await opendir(folder)) {
        entries += 1;
        if (entries > bounds.entries) {
          stop(`${bounds.entries} folder entries`);
          break;
        }
        if (entry.isDirectory()) {
          const skipped =
            entry.name.startsWith(".") || entry.name === "node_modules";
          if (!skipped) names.push({ name: entry.name, folder: true });
        } else if (
          entry.isFile() &&
          endings.some((ending) => entry.name.endsWith(ending))
        ) {
          names.push({ name: entry.name, folder: false });
        }
      }
    } catch (error) {
      findings.push({
        severity: "failure",
        message: `cannot be read (${(error as NodeJS.ErrnoException).code})`,
        rule: CHECK_RULES.unreadable,
        file: spell(folder),
      });
      return;
    }
    names.sort((a, b) => byCodeUnit(a.name, b.name));
    for (const { name, folder: isFolder } of names) {
      if (stopped) return;
      const path = join(folder, name);
      if (isFolder) await walk(path, depth + 1);
      else add(path);
    }
  };

  for (const target of targets) {
    if (stopped) break;
    if (target.folder) await walk(target.path, 0);
    else add(target.path);
  }
  return { files: [...files].sort(byCodeUnit), findings };
}
