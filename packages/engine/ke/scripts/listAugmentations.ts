import { relative, sep } from "node:path";
import {
  isModuleDeclaration,
  isStringLiteral,
  type SourceFile,
} from "typescript/unstable/ast";
import type { Program } from "typescript/unstable/async";
import type { Augmentation } from "./types.js";

/**
 * Lists the blocks that declare something outside their own module, in the
 * declaration files of `program` under `emitDir`: `declare module "…"` and
 * `declare global`, written at the top level of a file. Loading the file
 * applies them, whatever the file exports.
 *
 * @param program - The program of a session whose open files are the entries
 *   of a package: it holds those files and every file they load.
 * @param emitDir - Absolute path of the directory that holds the package's
 *   declaration files.
 * @returns One item per block, by file name and then by place in the file,
 *   labelled `declare module "<name>" (<declaring file>)` or
 *   `declare global (<declaring file>)`.
 */
export default async function listAugmentations(
  program: Program,
  emitDir: string,
): Promise<Augmentation[]> {
  const augmentations: Augmentation[] = [];
  const fileNames = (await program.getSourceFileNames())
    .filter((fileName) => fileName.startsWith(emitDir + sep))
    .sort();
  for (const fileName of fileNames) {
    const file = (await program.getSourceFile(fileName)) as SourceFile;
    const declaringFile = relative(emitDir, fileName).replaceAll(sep, "/");
    for (const statement of file.statements) {
      if (!isModuleDeclaration(statement)) continue;
      const name = statement.name.getText(file);
      if (isStringLiteral(statement.name)) {
        augmentations.push({
          label: `declare module ${name} (${declaringFile})`,
          declaration: statement,
        });
      } else if (name === "global") {
        augmentations.push({
          label: `declare global (${declaringFile})`,
          declaration: statement,
        });
      }
    }
  }
  return augmentations;
}
