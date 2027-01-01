import { isVariableDeclaration, type Node } from "typescript/unstable/ast";
import type { Symbol as CompilerSymbol } from "typescript/unstable/async";

/**
 * Resolves the declarations of `symbol` to the nodes that hold their text.
 * For a variable, the node is the whole statement, which holds `declare const`;
 * a statement that declares two variables is the node of each.
 *
 * @param symbol - A symbol of an open compiler session.
 * @returns One node per declaration, in the order the compiler lists them.
 */
export default async function resolveDeclarations(
  symbol: CompilerSymbol,
): Promise<Node[]> {
  const declarations: Node[] = [];
  for (const handle of symbol.declarations) {
    const node = (await handle.resolve()) as Node;
    declarations.push(isVariableDeclaration(node) ? node.parent.parent : node);
  }
  return declarations;
}
