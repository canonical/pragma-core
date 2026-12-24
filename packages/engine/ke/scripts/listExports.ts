import {
  isExportDeclaration,
  isExportSpecifier,
  isImportClause,
  isImportSpecifier,
  isSourceFile,
  type Node,
  SyntaxKind,
} from "typescript/unstable/ast";
import {
  type Checker,
  type Symbol as CompilerSymbol,
  SymbolFlags,
} from "typescript/unstable/async";
import resolveDeclarations from "./resolveDeclarations.js";
import type { ExportedName } from "./types.js";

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
 * Lists the names that the module `moduleSymbol` exports, each followed to the
 * declarations it stands for.
 *
 * A name is marked type-only when a re-export or import between the module
 * and the declaration carries `type`. A name that stands for a whole module
 * (`export * as ns from "./x.js"`) is replaced by that module's exports, each
 * named `ns.<member>` and marked type-only when the namespace is.
 *
 * Only what resolves in the session can be listed: `export * from "<module>"`
 * lists no name when the module does not resolve.
 *
 * @param checker - The checker of the session that holds `moduleSymbol`.
 * @param moduleSymbol - The symbol of a module file.
 * @param entryKey - The exports-map key the module is listed for, used in
 *   error messages.
 * @returns The exported names, in the order the compiler lists them.
 * @throws When a name is exported from a module that does not resolve
 *   (`export { x } from "<module>"`), naming `x`.
 */
export default async function listExports(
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
