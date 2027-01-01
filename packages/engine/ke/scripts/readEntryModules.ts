import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  isCallExpression,
  isExportDeclaration,
  isImportDeclaration,
  isStringLiteral,
  type Node,
  type StringLiteral,
  SyntaxKind,
} from "typescript/unstable/ast";
import { API } from "typescript/unstable/async";
import type { EntryModule } from "./types.js";

/**
 * Emits the JavaScript of the package in `packageDir` into `emitDir`, with the
 * compiler that the package depends on and its `tsconfig.build.json`, and
 * without comments.
 *
 * @throws When the compiler reports an error, with the compiler's output.
 */
function emitModules(packageDir: string, emitDir: string): void {
  const compiler = createRequire(join(packageDir, "package.json")).resolve(
    "typescript/package.json",
  );
  const emit = spawnSync(
    process.execPath,
    [
      join(dirname(compiler), "bin", "tsc"),
      "-p",
      join(packageDir, "tsconfig.build.json"),
      "--removeComments",
      "--outDir",
      emitDir,
      "--declarationDir",
      emitDir,
    ],
    { encoding: "utf8" },
  );
  if (emit.status !== 0) {
    throw new Error(
      `The compiler could not emit the modules of ${packageDir}:\n${emit.stdout}${emit.stderr}`,
    );
  }
}

/**
 * Lists what a module loads when it runs: the specifier of each `import` and
 * `export … from` declaration and of each `import()` call, in the order they
 * are written.
 *
 * @throws When an `import()` call names its module by anything but a string
 *   literal: what it loads cannot be read.
 */
function listSpecifiers(module: Node, path: string): string[] {
  const specifiers: string[] = [];
  const visit = (node: Node): void => {
    if (isImportDeclaration(node) || isExportDeclaration(node)) {
      // `export { x }` names no module.
      if (node.moduleSpecifier) {
        specifiers.push((node.moduleSpecifier as StringLiteral).text);
      }
    } else if (
      isCallExpression(node) &&
      node.expression.kind === SyntaxKind.ImportKeyword
    ) {
      const argument = node.arguments[0] as Node;
      if (!isStringLiteral(argument)) {
        throw new Error(
          `${path} calls import() with something else than a string literal.`,
        );
      }
      specifiers.push(argument.text);
    }
    node.forEachChild(visit);
  };
  visit(module);
  return specifiers;
}

/**
 * Reads the modules that one entry of the package in `packageDir` runs: the
 * module the entry names, and every module of the package that one of them
 * imports, statically or with `import()`.
 *
 * The modules are the JavaScript that the compiler the package depends on
 * emits from the current sources, with `tsconfig.build.json`, into a temporary
 * directory that is removed before this function returns; `dist/` is neither
 * read nor written, so a build that is out of date changes nothing. Imports of
 * types and comments are not emitted: what is left is what runs.
 *
 * @param packageDir - Absolute path of the package directory.
 * @param entryKey - A key of the `exports` map whose `import` path is under
 *   the `outDir` of `tsconfig.build.json`.
 * @returns One item per module, in the order they are reached.
 * @throws When the compiler reports an error, or when a module calls
 *   `import()` with anything but a string literal.
 */
export default async function readEntryModules(
  packageDir: string,
  entryKey: string,
): Promise<EntryModule[]> {
  const emitDir = realpathSync(mkdtempSync(join(tmpdir(), "entry-modules-")));
  const api = new API({ cwd: packageDir });
  try {
    const { options } = await api.parseConfigFile(
      join(packageDir, "tsconfig.build.json"),
    );
    const manifest: { exports: Record<string, { import: string }> } =
      JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
    emitModules(packageDir, emitDir);

    const entry = manifest.exports[entryKey] as { import: string };
    const pending = [
      join(
        emitDir,
        relative(options.outDir as string, resolve(packageDir, entry.import)),
      ),
    ];
    const modules = new Map<string, EntryModule>();
    for (let file = pending.shift(); file; file = pending.shift()) {
      if (modules.has(file)) continue;
      const snapshot = await api.updateSnapshot({ openFiles: [file] });
      const project = await snapshot.getDefaultProjectForFile(file);
      const source = (await project?.program.getSourceFile(file)) as Node;
      const path = relative(emitDir, file).replaceAll(sep, "/");
      const specifiers = listSpecifiers(source, path);
      modules.set(file, { path, text: readFileSync(file, "utf8"), specifiers });
      for (const specifier of specifiers) {
        if (specifier.startsWith(".")) {
          pending.push(resolve(dirname(file), specifier));
        }
      }
    }
    return [...modules.values()];
  } finally {
    await api.close();
    rmSync(emitDir, { recursive: true });
  }
}
