import { opendir, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { CHECK_RULES } from "./constants.js";
import type {
  CheckBounds,
  CheckFinding,
  CheckTarget,
  GatheredFile,
  GatheredFiles,
} from "./types.js";

/** Compare two names by code unit, the same in every locale. */
const compareCodeUnits = (a: string, b: string): number =>
  Number(a > b) - Number(a < b);

/** Whether a folder is still itself: its real path is the path it was reached by. */
async function isSameFolder(path: string): Promise<boolean> {
  try {
    return (await realpath(path)) === path;
  } catch {
    return false;
  }
}

/**
 * Gather the files a declared check reads from the paths it was named: a
 * file stands for itself, a folder for every regular file beneath it whose
 * name has one of `endings`. A link is never followed at any level, hidden
 * folders and `node_modules` are not entered, and a folder below
 * `bounds.depth` is reported instead of entered. A folder is listed only if
 * its real path is the path it was reached by, before and after the listing,
 * so a folder swapped for a link gives none of its names; such a folder is
 * one finding named by the path it was named under. A folder that cannot be
 * read is one finding, and everything else is still gathered. A named folder
 * holding no file to read is a finding too, so a mistyped folder does not
 * pass. Gathering stops, with a finding, after `bounds.entries` folder
 * entries or `bounds.files` files. A file named twice, or under two named
 * folders, is gathered once, spelled the first way it was found.
 *
 * @param targets - The named paths.
 * @param endings - The endings a file in a folder must have.
 * @param bounds - The bounds it stops at.
 * @returns The files, sorted by real path, and the findings.
 * @note Impure — reads folders.
 */
export default async function gatherCheckFiles(
  targets: readonly CheckTarget[],
  endings: readonly string[],
  bounds: Pick<CheckBounds, "depth" | "entries" | "files">,
): Promise<GatheredFiles> {
  const files = new Map<string, GatheredFile>();
  const findings: CheckFinding[] = [];
  let entries = 0;
  let stopped = false;
  // Files found under the named folder being walked, gathered before or not.
  let matched = 0;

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
  const add = (file: GatheredFile): void => {
    if (files.has(file.path)) return;
    if (files.size >= bounds.files) {
      stop(`${bounds.files} files`);
      return;
    }
    files.set(file.path, file);
  };

  const walk = async (
    target: CheckTarget,
    folder: string,
    depth: number,
  ): Promise<void> => {
    const spelled = join(target.named, relative(target.path, folder));
    if (depth > bounds.depth) {
      findings.push({
        severity: "failure",
        message: `is deeper than ${bounds.depth} folders, and was not read`,
        rule: CHECK_RULES.tooDeep,
        file: spelled,
      });
      return;
    }
    const names: { name: string; folder: boolean }[] = [];
    try {
      if (!(await isSameFolder(folder))) throw new Error("swapped");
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
      if (!(await isSameFolder(folder))) throw new Error("swapped");
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      findings.push(
        code === undefined
          ? {
              severity: "failure",
              message: "a folder under it changed while it was read",
              rule: CHECK_RULES.outside,
              file: target.named,
            }
          : {
              severity: "failure",
              message: `cannot be read (${code})`,
              rule: CHECK_RULES.unreadable,
              file: spelled,
            },
      );
      return;
    }
    names.sort((a, b) => compareCodeUnits(a.name, b.name));
    for (const { name, folder: isFolder } of names) {
      if (stopped) return;
      const path = join(folder, name);
      if (isFolder) await walk(target, path, depth + 1);
      else {
        matched += 1;
        add({ path, file: join(spelled, name), named: target.named });
      }
    }
  };

  for (const target of targets) {
    if (stopped) break;
    if (!target.folder) {
      add({ path: target.path, file: target.named, named: target.named });
      continue;
    }
    matched = 0;
    const found = findings.length;
    await walk(target, target.path, 0);
    if (matched === 0 && findings.length === found) {
      findings.push({
        severity: "failure",
        message: `holds no file ending in ${endings.join(" or ")}`,
        rule: CHECK_RULES.noFiles,
        file: target.named,
      });
    }
  }
  return {
    files: [...files.values()].sort((a, b) => compareCodeUnits(a.path, b.path)),
    findings,
  };
}
