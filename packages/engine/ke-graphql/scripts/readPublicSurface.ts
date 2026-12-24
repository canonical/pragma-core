import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  type Identifier,
  isComputedPropertyName,
  isExportDeclaration,
  isExportSpecifier,
  isExpressionWithTypeArguments,
  isIdentifier,
  isImportClause,
  isImportSpecifier,
  isImportTypeNode,
  isSourceFile,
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

/** One key of the exports map, with the declaration file emitted for it. */
interface Entry {
  key: string;
  /** The `types` path as `package.json` writes it. */
  types: string;
  /** Absolute path of the emitted declaration file. */
  file: string;
}

/** One exported name of an entry, with the declarations it resolves to. */
interface ExportedName {
  name: string;
  isTypeOnly: boolean;
  target: CompilerSymbol;
  declarations: Node[];
}

/** One entry's exported names, with the checker that resolved them. */
interface ListedEntry {
  key: string;
  checker: Checker;
  names: ExportedName[];
}

/** A declaration of this package that no entry exports. */
interface UnexportedType {
  /** `<name> (<declaring file>)`. */
  label: string;
  declarations: Node[];
  /** Entry key to the exported names of that entry that reach the type. */
  reachedBy: Map<string, Set<string>>;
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

/** Names the recorded file for one key of the exports map. */
function nameSurfaceFile(entryKey: string): string {
  return entryKey === "."
    ? "root.txt"
    : `${entryKey.slice(2).replaceAll("/", ".")}.txt`;
}

/** Indents the text of each declaration by two spaces, one line per item. */
function indentDeclarations(declarations: Node[]): string[] {
  return declarations.flatMap((declaration) =>
    declaration
      .getText(declaration.getSourceFile())
      .split("\n")
      .map((line) => `  ${line}`),
  );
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

/** Collects the identifiers of a dotted name, left to right. */
function collectIdentifiers(name: Node): Identifier[] {
  if (isIdentifier(name)) return [name];
  const identifiers: Identifier[] = [];
  name.forEachChild((part) => {
    identifiers.push(...collectIdentifiers(part));
  });
  return identifiers;
}

/**
 * Collects the dotted names that `declaration` writes where a caller would
 * need the name to write the same declaration: type references, `extends` and
 * `implements` clauses, `typeof` queries, the member named after an
 * `import("…")` type, and computed property keys.
 */
function collectWrittenNames(declaration: Node): Identifier[][] {
  const names: Identifier[][] = [];
  const visit = (node: Node): void => {
    if (isTypeReferenceNode(node)) {
      names.push(collectIdentifiers(node.typeName));
    } else if (isTypeQueryNode(node)) {
      names.push(collectIdentifiers(node.exprName));
    } else if (
      isExpressionWithTypeArguments(node) ||
      isComputedPropertyName(node)
    ) {
      names.push(collectIdentifiers(node.expression));
    } else if (isImportTypeNode(node) && node.qualifier) {
      names.push(collectIdentifiers(node.qualifier));
    }
    node.forEachChild(visit);
  };
  visit(declaration);
  return names;
}

/** Resolves the declarations of `symbol` to the nodes that hold their text. */
async function resolveDeclarations(symbol: CompilerSymbol): Promise<Node[]> {
  const declarations: Node[] = [];
  for (const handle of symbol.declarations) {
    const node = (await handle.resolve()) as Node;
    // A variable's declaration holds only its name and type: the statement
    // around it holds `declare const`.
    declarations.push(isVariableDeclaration(node) ? node.parent.parent : node);
  }
  return declarations;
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
  return {
    name: exported.name,
    isTypeOnly,
    target,
    declarations: await resolveDeclarations(target),
  };
}

/**
 * Lists the names that the module `moduleSymbol` exports. A name that stands
 * for a whole module (`export * as ns from "./x.js"`) is replaced by that
 * module's exports, each named `ns.<member>` and marked type-only when the
 * namespace is.
 */
async function listExports(
  checker: Checker,
  moduleSymbol: CompilerSymbol,
  entryKey: string,
): Promise<ExportedName[]> {
  const names: ExportedName[] = [];
  for (const exported of await checker.getExportsOfModule(moduleSymbol)) {
    const followed = await followExport(checker, exported, entryKey);
    if (!followed.declarations.some(isSourceFile)) {
      names.push(followed);
      continue;
    }
    for (const member of await listExports(
      checker,
      followed.target,
      entryKey,
    )) {
      names.push({
        ...member,
        name: `${followed.name}.${member.name}`,
        isTypeOnly: followed.isTypeOnly || member.isTypeOnly,
      });
    }
  }
  return names;
}

/**
 * Reads the keys of the exports map of the package in `packageDir`, and
 * places each one's declaration file under `emitDir`.
 *
 * @throws When `package.json` has no `exports` map, when `declarationDir` is
 *   not a path, or when an entry has no `types` path.
 */
function locateEntries(
  packageDir: string,
  declarationDir: unknown,
  emitDir: string,
): Entry[] {
  const manifest: { exports?: Record<string, { types?: unknown }> } =
    JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  if (!manifest.exports) {
    throw new Error(`package.json of ${packageDir} has no "exports" map.`);
  }
  if (typeof declarationDir !== "string") {
    throw new Error(
      `tsconfig.build.json of ${packageDir} sets no "declarationDir".`,
    );
  }
  return Object.entries(manifest.exports).map(([key, { types }]) => {
    if (typeof types !== "string") {
      throw new Error(
        `Entry "${key}" of the exports map of ${packageDir} has no "types" path.`,
      );
    }
    return {
      key,
      types,
      file: join(emitDir, relative(declarationDir, resolve(packageDir, types))),
    };
  });
}

/**
 * Emits the declarations of the package in `packageDir` into `emitDir`, with
 * the package's compiler and `tsconfig.build.json`, and without comments.
 *
 * @throws When the compiler reports an error, with the compiler's output.
 */
function emitDeclarations(packageDir: string, emitDir: string): void {
  const emit = spawnSync(
    process.execPath,
    [
      TSC,
      "-p",
      join(packageDir, "tsconfig.build.json"),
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
}

/** Renders the recorded text of one entry from its exported names. */
function renderEntry(names: ExportedName[]): string {
  const blocks = new Map<string, string>();
  for (const { name, isTypeOnly, declarations } of names) {
    blocks.set(
      name,
      [
        isTypeOnly ? `type ${name}` : name,
        ...indentDeclarations(declarations),
      ].join("\n"),
    );
  }
  return [...blocks.keys()]
    .sort()
    .map((name) => `${blocks.get(name)}\n`)
    .join("");
}

/**
 * Finds what `declaration` names that is declared under `emitDir` and that no
 * entry exports. Type parameters do not count. A dotted name counts by its
 * first part that is not a whole module.
 */
async function findUnexported(
  checker: Checker,
  declaration: Node,
  emitDir: string,
  exportedIds: Set<number>,
): Promise<Map<CompilerSymbol, string>> {
  const found = new Map<CompilerSymbol, string>();
  for (const identifiers of collectWrittenNames(declaration)) {
    for (const written of await checker.getSymbolAtLocation(identifiers)) {
      if (!written) break;
      const symbol =
        written.flags & SymbolFlags.Alias
          ? await checker.getAliasedSymbol(written)
          : written;
      const declaredAt = (await symbol.declarations.at(0)?.resolve()) as
        | Node
        | undefined;
      // A whole module (`import * as ns`) is not a type: the next part of
      // the dotted name is.
      if (declaredAt?.kind === SyntaxKind.SourceFile) continue;
      const declaringFile = declaredAt?.getSourceFile().fileName;
      if (
        declaringFile?.startsWith(emitDir + sep) &&
        !(symbol.flags & SymbolFlags.TypeParameter) &&
        !exportedIds.has(symbol.id)
      ) {
        found.set(
          symbol,
          `${symbol.name} (${relative(emitDir, declaringFile).replaceAll(sep, "/")})`,
        );
      }
      break;
    }
  }
  return found;
}

/**
 * Collects every unexported declaration that the exported names of `listed`
 * reach: the ones an exported declaration names, the ones those name, and so
 * on.
 */
async function collectUnexportedTypes(
  listed: ListedEntry[],
  emitDir: string,
  exportedIds: Set<number>,
): Promise<UnexportedType[]> {
  const unexported = new Map<number, UnexportedType>();
  for (const { key, checker, names } of listed) {
    for (const { name, declarations } of names) {
      const reached = new Set<number>();
      const pending = [...declarations];
      for (
        let declaration = pending.pop();
        declaration;
        declaration = pending.pop()
      ) {
        for (const [symbol, label] of await findUnexported(
          checker,
          declaration,
          emitDir,
          exportedIds,
        )) {
          if (reached.has(symbol.id)) continue;
          reached.add(symbol.id);
          const type = unexported.get(symbol.id) ?? {
            label,
            declarations: await resolveDeclarations(symbol),
            reachedBy: new Map<string, Set<string>>(),
          };
          unexported.set(symbol.id, type);
          type.reachedBy.set(
            key,
            (type.reachedBy.get(key) ?? new Set()).add(name),
          );
          pending.push(...type.declarations);
        }
      }
    }
  }
  return [...unexported.values()];
}

/** Renders the recorded text of the unexported types, sorted by block. */
function renderUnexportedTypes(unexported: UnexportedType[]): string {
  return unexported
    .map(({ label, declarations, reachedBy }) => {
      const users = [...reachedBy]
        .map(([key, names]) => `${key}: ${[...names].sort().join(", ")}`)
        .join("; ");
      return `${[`${label} <- ${users}`, ...indentDeclarations(declarations)].join("\n")}\n`;
    })
    .sort()
    .join("");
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
 *   of its declarations, indented by two spaces. A name that stands for a
 *   whole module (`export * as ns from "./x.js"`) is listed as that module's
 *   exports, each named `ns.<member>`.
 * - `unexported-types.txt`: one block for each declaration that an exported
 *   declaration reaches and that no entry of the package exports. The first
 *   line is `<name> (<declaring file>) <- <entry>: <exported names>`, with
 *   `; <entry>: <exported names>` for each further entry; the text of the
 *   declarations follows, indented by two spaces. Blocks are sorted by code
 *   unit. A declaration is reached when an exported declaration names it, or
 *   when a declaration that is itself reached names it; the exported names
 *   on the first line are the ones it is reached from. A name counts where a
 *   caller would have to write it: in a type reference, an `extends` or
 *   `implements` clause, a `typeof` query, the member named after an
 *   `import("…")` type, or a computed property key (a `unique symbol`
 *   constant). It counts when it is declared in this package and is not a
 *   type parameter. A dotted name counts by its first part that is not a
 *   whole module.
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
 * @throws When `package.json` has no `exports` map, when
 *   `tsconfig.build.json` sets no `declarationDir`, when an entry has no
 *   `types` path, when the compiler reports an error, when an entry has no
 *   emitted declaration file, or when an exported name comes from another
 *   package.
 */
export default async function readPublicSurface(
  packageDir: string,
): Promise<Map<string, string>> {
  const emitDir = realpathSync(mkdtempSync(join(tmpdir(), "public-surface-")));
  const api = new API({ cwd: packageDir });
  try {
    const { options } = await api.parseConfigFile(
      join(packageDir, "tsconfig.build.json"),
    );
    const entries = locateEntries(packageDir, options.declarationDir, emitDir);
    emitDeclarations(packageDir, emitDir);
    const snapshot = await api.updateSnapshot({
      openFiles: entries.map((entry) => entry.file),
    });

    const listed: ListedEntry[] = [];
    for (const { key, types, file } of entries) {
      const project = await snapshot.getDefaultProjectForFile(file);
      const sourceFile = await project?.program.getSourceFile(file);
      const moduleSymbol =
        sourceFile && (await project?.checker.getSymbolAtLocation(sourceFile));
      if (!project || !moduleSymbol) {
        throw new Error(
          `Entry "${key}" has no emitted declaration file: "${types}" is not a module under ${options.declarationDir}.`,
        );
      }
      listed.push({
        key,
        checker: project.checker,
        names: await listExports(project.checker, moduleSymbol, key),
      });
    }
    const exportedIds = new Set(
      listed.flatMap(({ names }) => names.map(({ target }) => target.id)),
    );

    const surface = new Map<string, string>();
    for (const { key, names } of listed) {
      surface.set(nameSurfaceFile(key), renderEntry(names));
    }
    surface.set(
      "unexported-types.txt",
      renderUnexportedTypes(
        await collectUnexportedTypes(listed, emitDir, exportedIds),
      ),
    );
    return surface;
  } finally {
    await api.close();
    rmSync(emitDir, { recursive: true });
  }
}
