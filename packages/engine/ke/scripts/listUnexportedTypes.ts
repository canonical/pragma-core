import { relative, sep } from "node:path";
import {
  type Identifier,
  isComputedPropertyName,
  isExpressionWithTypeArguments,
  isIdentifier,
  isImportTypeNode,
  isLiteralTypeNode,
  isTypeQueryNode,
  isTypeReferenceNode,
  type Node,
  SyntaxKind,
} from "typescript/unstable/ast";
import {
  type Checker,
  type Symbol as CompilerSymbol,
  SymbolFlags,
} from "typescript/unstable/async";
import resolveDeclarations from "./resolveDeclarations.js";
import type { ListedEntry, UnexportedType } from "./types.js";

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
 * Collects what `declaration` writes where a caller would need a name to
 * write the same declaration. `names` holds the dotted names of type
 * references, `extends` and `implements` clauses, `typeof` queries, the member
 * named after an `import("…")` type, and computed property keys. `modules`
 * holds the module specifiers of `import("…")` types that name no member.
 */
function collectWritten(declaration: Node): {
  names: Identifier[][];
  modules: Node[];
} {
  const names: Identifier[][] = [];
  const modules: Node[] = [];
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
    } else if (isImportTypeNode(node) && isLiteralTypeNode(node.argument)) {
      modules.push(node.argument.literal);
    }
    node.forEachChild(visit);
  };
  visit(declaration);
  return { names, modules };
}

/**
 * Resolves what `declaration` writes to symbols: one list per dotted name,
 * holding the symbol of each part, and one list of one symbol per export of a
 * module that is written whole.
 */
async function resolveWritten(
  checker: Checker,
  declaration: Node,
): Promise<(CompilerSymbol | undefined)[][]> {
  const { names, modules } = collectWritten(declaration);
  const written: (CompilerSymbol | undefined)[][] = [];
  for (const identifiers of names) {
    written.push(await checker.getSymbolAtLocation(identifiers));
  }
  for (const moduleSymbol of await checker.getSymbolAtLocation(modules)) {
    // A module of another package does not resolve: it holds no declaration
    // of this package.
    if (!moduleSymbol) continue;
    for (const exported of await checker.getExportsOfModule(moduleSymbol)) {
      written.push([exported]);
    }
  }
  return written;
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
  for (const parts of await resolveWritten(checker, declaration)) {
    for (const written of parts) {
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
 * Lists every declaration that the exported names of `listed` reach and that
 * none of them stands for.
 *
 * A declaration is reached when an exported declaration names it, or when a
 * declaration that is itself reached names it. A name counts where a caller
 * would have to write it: in a type reference, an `extends` or `implements`
 * clause, a `typeof` query, the member named after an `import("…")` type, or
 * a computed property key (a `unique symbol` constant). An `import("…")` type
 * that names no member (`typeof import("./x.js")`) counts as naming every
 * export of that module. A name counts when it is declared in a file under
 * `emitDir` and is not a type parameter. A dotted name counts by its first
 * part that is not a whole module.
 *
 * @param listed - The exported names of every entry of the package.
 * @param emitDir - Absolute path of the directory that holds the package's
 *   declaration files.
 * @returns One item per declaration, in the order they are reached, each with
 *   the exported names it is reached from, by entry.
 */
export default async function listUnexportedTypes(
  listed: ListedEntry[],
  emitDir: string,
): Promise<UnexportedType[]> {
  const exportedIds = new Set(
    listed.flatMap(({ names }) => names.map(({ target }) => target.id)),
  );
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
