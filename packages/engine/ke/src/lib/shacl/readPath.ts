import type { ShaclPath, Term } from "../types.js";
import { RDF_FIRST, SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readList from "./readList.js";
import type { GraphIndex } from "./types.js";

const UNARY_PATHS = [
  ["inversePath", "inverse"],
  ["zeroOrMorePath", "zeroOrMore"],
  ["oneOrMorePath", "oneOrMore"],
  ["zeroOrOnePath", "zeroOrOne"],
] as const;

/** Reads a path, refusing a blank node that is already on the stack. */
function readPathNode(
  graph: GraphIndex,
  node: Term,
  stack: Set<string>,
): ShaclPath {
  if (node.termType === "NamedNode") {
    return { kind: "predicate", iri: node.value };
  }
  const key = formatTerm(node);
  if (node.termType === "Literal" || stack.has(key)) {
    throw new Error(`SHACL: ${key} is not a well-formed property path`);
  }
  const inner = new Set(stack).add(key);
  const readMembers = (list: Term): ShaclPath[] => {
    const members = readList(graph, list);
    if (!members || members.length < 2) {
      throw new Error(`SHACL: ${key} needs a list of at least two paths`);
    }
    return members.map((member) => readPathNode(graph, member, inner));
  };

  if (graph.findObjects(node, RDF_FIRST).length > 0) {
    return { kind: "sequence", paths: readMembers(node) };
  }
  const [alternatives] = graph.findObjects(node, `${SH}alternativePath`);
  if (alternatives) {
    return { kind: "alternative", paths: readMembers(alternatives) };
  }
  for (const [predicate, kind] of UNARY_PATHS) {
    const [operand] = graph.findObjects(node, `${SH}${predicate}`);
    if (operand) {
      return { kind, path: readPathNode(graph, operand, inner) };
    }
  }
  throw new Error(`SHACL: ${key} is not a well-formed property path`);
}

/**
 * Read a SHACL property path from the shapes graph.
 *
 * A list is read as a sequence path before any other form, so a node that
 * is both a list and, say, an inverse path counts as the sequence.
 *
 * @throws When the node is not a well-formed path, or refers to itself.
 */
export default function readPath(graph: GraphIndex, node: Term): ShaclPath {
  return readPathNode(graph, node, new Set());
}
