import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SourceFile } from "typescript/unstable/ast";
import {
  API,
  type Symbol as CompilerSymbol,
  type Project,
} from "typescript/unstable/async";

/**
 * Writes declaration files under `dir` and opens a compiler session on some of
 * them, so that a test can hand their symbols to the functions that list a
 * surface. The caller closes the session (`api.close()`) and removes `dir`.
 *
 * @param dir - Absolute path of an existing directory, with symbolic links
 *   resolved.
 * @param files - Path under `dir`, with `/` between its parts, to the text of
 *   the file. Directories are created.
 * @param opened - The paths of `files` that the session opens. The files they
 *   import are loaded with them.
 * @returns The session, and for each opened path the project that holds the
 *   file and the symbol of its module.
 */
export default async function openDeclarations(
  dir: string,
  files: Record<string, string>,
  opened: string[],
): Promise<{
  api: API;
  modules: Map<string, { project: Project; symbol: CompilerSymbol }>;
}> {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const api = new API({ cwd: dir });
  const snapshot = await api.updateSnapshot({
    openFiles: opened.map((path) => join(dir, path)),
  });
  const modules = new Map<
    string,
    { project: Project; symbol: CompilerSymbol }
  >();
  for (const path of opened) {
    const file = join(dir, path);
    const project = (await snapshot.getDefaultProjectForFile(file)) as Project;
    const symbol = (await project.checker.getSymbolAtLocation(
      (await project.program.getSourceFile(file)) as SourceFile,
    )) as CompilerSymbol;
    modules.set(path, { project, symbol });
  }
  return { api, modules };
}
