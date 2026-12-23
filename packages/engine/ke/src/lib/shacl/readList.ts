import type { Term } from "../types.js";
import { RDF_FIRST, RDF_NIL, RDF_REST } from "./constants.js";
import formatTerm from "./formatTerm.js";
import type { GraphIndex } from "./types.js";

/**
 * Read the members of a SHACL list: a chain of nodes with exactly one
 * `rdf:first` and one `rdf:rest` each, ending at `rdf:nil`, without cycles.
 * Returns undefined when the node is not such a list.
 */
export default function readList(
  graph: GraphIndex,
  node: Term,
): Term[] | undefined {
  const members: Term[] = [];
  const seen = new Set<string>();
  let current = node;
  while (!(current.termType === "NamedNode" && current.value === RDF_NIL)) {
    const key = formatTerm(current);
    const first = graph.findObjects(current, RDF_FIRST);
    const rest = graph.findObjects(current, RDF_REST);
    const [member] = first;
    const [next] = rest;
    if (
      current.termType === "Literal" ||
      seen.has(key) ||
      first.length !== 1 ||
      rest.length !== 1 ||
      !member ||
      !next
    ) {
      return undefined;
    }
    seen.add(key);
    members.push(member);
    current = next;
  }
  const nilFirst = graph.findObjects(current, RDF_FIRST);
  const nilRest = graph.findObjects(current, RDF_REST);
  return nilFirst.length === 0 && nilRest.length === 0 ? members : undefined;
}
