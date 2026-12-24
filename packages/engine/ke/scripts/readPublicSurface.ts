import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  type EntityName,
  type Identifier,
  isExportDeclaration,
  isExportSpecifier,
  isExpressionWithTypeArguments,
  isImportClause,
  isImportSpecifier,
  isImportTypeNode,
  isQualifiedName,
  isTypeQueryNode,
  isTypeReferenceNode,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from "typescript/unstable/ast";
import {
  API,
  type Checker,
  type Symbol as CompilerSymbol,
  SymbolFlags,
} from "typescript/unstable/async";

/** One exported name of an entry, with the declarations it resolves to. */
interface ExportedName {
  name: string;
  isTypeOnly: boolean;
  target: CompilerSymbol;
  declarations: Node[];
}

/**
 * The compiler's own command-line program, run as a child process to emit the
 * declarations. Resolved from this file, so it is the compiler this package
 * depends on.
 */
const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

/** The name of the recorded file for one key of the exports map. */
function fileNameOf(entryKey: string): string {
  return entryKey === "."
    ? "root.txt"
    : `${entryKey.slice(2).replaceAll("/", ".")}.txt`;
}

/** Whether a re-export or import written at `node` carries `type`. */
function isTypeOnlyAt(node: Node): boolean {
  for (let at: Node | undefined = node; at; at = at.parent) {
    if (isExportSpecifier(at) && at.isTypeOnly) return true;
    if (isExportDeclaration(at) && at.isTypeOnly) return true;
    if (isImportSpecifier(at) && at.isTypeOnly) return true;
    if (isImportClause(at) && at.phaseModifier === SyntaxKind.TypeKeyword) {
      return true;
    }
  }
  return false;
}

/** The identifiers of a dotted name, left to right. */
function identifiersOf(name: EntityName): Identifier[] {
  return isQualifiedName(name)
    ? [...identifiersOf(name.left), name.right]
    : [name];
}

/**
 * The dotted names written in type positions inside `declaration`: type
 * references, `extends` and `implements` clauses, `typeof` queries and the
 * member named after an `import("…")` type.
 */
function typeNamesIn(declaration: Node): Identifier[][] {
  const names: Identifier[][] = [];
  const visit = (node: Node): void => {
    if (isTypeReferenceNode(node)) {
      names.push(identifiersOf(node.typeName));
    } else if (isTypeQueryNode(node)) {
      names.push(identifiersOf(node.exprName));
    } else if (isExpressionWithTypeArguments(node)) {
      names.push(identifiersOf(node.expression as EntityName));
    } else if (isImportTypeNode(node) && node.qualifier) {
      names.push(identifiersOf(node.qualifier));
    }
    node.forEachChild(visit);
  };
  visit(declaration);
  return names;
}

/**
 * Follows one exported symbol to what it declares, noting whether any
 * re-export or import on the way carries `type`.
 */
async function followExport(
  checker: Checker,
  exported: CompilerSymbol,
  entryKey: string,
): Promise<ExportedName> {
  let isTypeOnly = false;
  let target = exported;
  while (target.flags & SymbolFlags.Alias) {
    for (const handle of target.declarations) {
      isTypeOnly ||= isTypeOnlyAt((await handle.resolve()) as Node);
    }
    const next = await checker.getImmediateAliasedSymbol(target);
    if (!next) {
      throw new Error(
        `Entry "${entryKey}" exports "${exported.name}" from a module outside this package's sources: its signature cannot be listed.`,
      );
    }
    target = next;
  }
  const declarations: Node[] = [];
  for (const handle of target.declarations) {
    const node = (await handle.resolve()) as Node;
    // A variable's declaration holds only its name and type: the statement
    // around it holds `export declare const`.
    declarations.push(isVariableDeclaration(node) ? node.parent.parent : node);
  }
  return { name: exported.name, isTypeOnly, target, declarations };
}

/**
 * Reads the public surface of the package in `packageDir` from its sources.
 *
 * The public surface is what the `exports` map of `package.json` offers: for
 * each entry, every exported name and the text of its declarations. It is read
 * from declarations that the package's own compiler emits, with
 * `tsconfig.build.json`, into a temporary directory that is removed before
 * this function returns; `dist/` is neither read nor written. Comments are
 * left out of the emitted declarations, so editing documentation does not
 * change the result.
 *
 * Returns the expected content of the `surface/` directory, keyed by file
 * name:
 *
 * - One file per entry: `root.txt` for `"."`, and for `"./a/b"` the file
 *   `a.b.txt`. Names are sorted by code unit. Each name is on a line of its
 *   own, prefixed with `type ` when a re-export or import between the entry
 *   and the declaration carries `type`, and is followed by the text of each
 *   of its declarations, indented by two spaces.
 * - `unexported-types.txt`: one sorted line for each type that an exported
 *   declaration names and that no entry of the package exports, as
 *   `<type> (<declaring file>) <- <entry>: <exported names>`. A type counts
 *   when it is written in a type position (a type reference, an `extends` or
 *   `implements` clause, a `typeof` query, or the member named after an
 *   `import("…")` type), is declared in this package and is not a type
 *   parameter. A dotted name counts by its first part that is not a whole
 *   module.
 *
 * Every entry of the `exports` map must carry a `types` path under the
 * `declarationDir` of `tsconfig.build.json`.
 *
 * Known limit: the declarations are emitted outside the package, where other
 * packages do not resolve. `export { x } from "<another package>"` is refused
 * with an error naming `x`, but `export * from "<another package>"` exports
 * names that cannot be seen here, and they are not listed.
 *
 * `@canonical/ke` and `@canonical/ke-graphql` each carry this same file.
 *
 * @param packageDir - Absolute path of the package directory.
 * @returns File name to expected text, for every file of `surface/`.
 * @throws When the compiler reports an error, when an entry has no emitted
 *   declaration file, or when an exported name comes from another package.
 */
export default async function readPublicSurface(
  packageDir: string,
): Promise<Map<string, string>> {
  const manifest: { exports: Record<string, { types: string }> } = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8"),
  );
  const buildConfig = join(packageDir, "tsconfig.build.json");
  const emitDir = realpathSync(mkdtempSync(join(tmpdir(), "public-surface-")));
  const api = new API({ cwd: packageDir });
  try {
    const emit = spawnSync(
      process.execPath,
      [
        TSC,
        "-p",
        buildConfig,
        "--emitDeclarationOnly",
        "--declarationMap",
        "false",
        "--removeComments",
        "--declarationDir",
        emitDir,
      ],
      { encoding: "utf8" },
    );
    if (emit.status !== 0) {
      throw new Error(
        `The compiler could not emit the declarations of ${packageDir}:\n${emit.stdout}${emit.stderr}`,
      );
    }

    const { options } = await api.parseConfigFile(buildConfig);
    const declarationDir = options.declarationDir as string;
    const entries = Object.entries(manifest.exports).map(([key, target]) => ({
      key,
      file: join(
        emitDir,
        relative(declarationDir, resolve(packageDir, target.types)),
      ),
    }));
    const snapshot = await api.updateSnapshot({
      openFiles: entries.map((entry) => entry.file),
    });

    // Pass 1: every entry's exported names, and the set of everything that
    // some entry exports.
    const exportedIds = new Set<number>();
    const listed: { key: string; checker: Checker; names: ExportedName[] }[] =
      [];
    for (const { key, file } of entries) {
      const project = await snapshot.getDefaultProjectForFile(file);
      const sourceFile = await project?.program.getSourceFile(file);
      const moduleSymbol =
        sourceFile && (await project?.checker.getSymbolAtLocation(sourceFile));
      if (!project || !moduleSymbol) {
        throw new Error(
          `Entry "${key}" has no emitted declaration file: "${manifest.exports[key].types}" is not a module under ${declarationDir}.`,
        );
      }
      const names: ExportedName[] = [];
      for (const exported of await project.checker.getExportsOfModule(
        moduleSymbol,
      )) {
        const followed = await followExport(project.checker, exported, key);
        exportedIds.add(followed.target.id);
        names.push(followed);
      }
      listed.push({ key, checker: project.checker, names });
    }

    // Pass 2: the text of each entry, and the types its declarations name
    // that pass 1 did not see exported.
    const surface = new Map<string, string>();
    const unexported: string[] = [];
    for (const { key, checker, names } of listed) {
      const blocks = new Map<string, string>();
      const namedBy = new Map<string, Set<string>>();
      for (const { name, isTypeOnly, declarations } of names) {
        const lines = [isTypeOnly ? `type ${name}` : name];
        for (const declaration of declarations) {
          const text = declaration.getText(declaration.getSourceFile());
          lines.push(...text.split("\n").map((line) => `  ${line}`));
          for (const identifiers of typeNamesIn(declaration)) {
            const symbols = await checker.getSymbolAtLocation(identifiers);
            for (const written of symbols) {
              if (!written) break;
              const symbol =
                written.flags & SymbolFlags.Alias
                  ? await checker.getAliasedSymbol(written)
                  : written;
              const declaredAt = (await symbol.declarations[0]?.resolve()) as
                | Node
                | undefined;
              // A whole module (`import * as ns`) is not a type: the next
              // part of the dotted name is.
              if (declaredAt?.kind === SyntaxKind.SourceFile) continue;
              const declaringFile = declaredAt?.getSourceFile().fileName;
              if (
                declaringFile?.startsWith(emitDir + sep) &&
                !(symbol.flags & SymbolFlags.TypeParameter) &&
                !exportedIds.has(symbol.id)
              ) {
                const type = `${symbol.name} (${relative(emitDir, declaringFile).replaceAll(sep, "/")})`;
                namedBy.set(type, (namedBy.get(type) ?? new Set()).add(name));
              }
              break;
            }
          }
        }
        blocks.set(name, lines.join("\n"));
      }
      surface.set(
        fileNameOf(key),
        [...blocks.keys()]
          .sort()
          .map((name) => `${blocks.get(name)}\n`)
          .join(""),
      );
      for (const [type, exportedNames] of namedBy) {
        unexported.push(
          `${type} <- ${key}: ${[...exportedNames].sort().join(", ")}\n`,
        );
      }
    }
    surface.set("unexported-types.txt", unexported.sort().join(""));
    return surface;
  } finally {
    await api.close();
    rmSync(emitDir, { recursive: true });
  }
}
