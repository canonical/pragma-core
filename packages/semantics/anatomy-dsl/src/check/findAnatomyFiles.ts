import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ANATOMY_FILE_ENDINGS, SKIPPED_FOLDERS } from "./constants.js";

/**
 * Find the anatomy files under a folder, depth first in name order: every
 * regular file whose name ends in `.anatomy.yaml` or `.anatomy.yml`. Hidden
 * folders and `node_modules` are not entered, and a symbolic link is never
 * followed, so the search stays inside the folder it was given. Each file is
 * spelled as `folder` joined with its path below it.
 *
 * @param folder - The folder, as the caller spells it.
 * @param cwd - The folder `folder` is read relative to.
 * @note Impure: reads the file system.
 */
export default async function findAnatomyFiles(
  folder: string,
  cwd: string,
): Promise<string[]> {
  const entries = await readdir(resolve(cwd, folder), {
    withFileTypes: true,
  });
  const found: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      const skipped =
        entry.name.startsWith(".") ||
        (SKIPPED_FOLDERS as readonly string[]).includes(entry.name);
      if (!skipped) found.push(...(await findAnatomyFiles(path, cwd)));
    } else if (
      entry.isFile() &&
      ANATOMY_FILE_ENDINGS.some((ending) => entry.name.endsWith(ending))
    ) {
      found.push(path);
    }
  }
  return found;
}
