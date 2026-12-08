import type { Term } from "../types.js";
import formatTerm from "./formatTerm.js";
import type { CompileScope } from "./types.js";

/**
 * The SPARQL form of a shapes-graph term a constraint compares against.
 *
 * @throws When the term is a blank node, which a query cannot name.
 */
export default function requireSparqlTerm(
  scope: CompileScope,
  term: Term,
): string {
  const sparql = scope.formatTerm(term);
  if (sparql === undefined) {
    throw new Error(
      `SHACL: the blank node ${formatTerm(term)} cannot be compared in a query`,
    );
  }
  return sparql;
}
