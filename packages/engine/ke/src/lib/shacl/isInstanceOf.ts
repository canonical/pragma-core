import type { Term } from "../types.js";
import { RDF_TYPE, RDFS_SUBCLASS_OF } from "./constants.js";
import formatTerm from "./formatTerm.js";
import type { GraphIndex } from "./types.js";

/**
 * Whether a node is a SHACL instance of a class in the shapes graph: one of
 * its types is the class or a subclass of it.
 */
export default function isInstanceOf(
  graph: GraphIndex,
  node: Term,
  classIri: string,
): boolean {
  const seen = new Set<string>();
  const pending = graph.findObjects(node, RDF_TYPE);
  for (let type = pending.pop(); type; type = pending.pop()) {
    const key = formatTerm(type);
    if (type.value === classIri && type.termType === "NamedNode") return true;
    if (!seen.has(key)) {
      seen.add(key);
      pending.push(...graph.findObjects(type, RDFS_SUBCLASS_OF));
    }
  }
  return false;
}
