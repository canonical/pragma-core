import { createStore, sparql, type Term } from "@canonical/ke";

/** One term as a comparable line: blank nodes collapse to `_:`, labels vary. */
function writeTerm(term: Term | undefined): string {
  if (term === undefined) return "?";
  if (term.termType === "NamedNode") return `<${term.value}>`;
  if (term.termType === "BlankNode") return "_:";
  const tag = term.language ? `@${term.language}` : "";
  const type = term.datatype ? `^^<${term.datatype}>` : "";
  return `${JSON.stringify(term.value)}${tag}${type}`;
}

/**
 * Test helper: parse a Turtle document with the repository's own parser and
 * return its triples as sorted N-Triples-like lines, so two documents can be
 * compared by what they assert rather than by how they spell it.
 *
 * @note Impure: creates and disposes a store. A document the parser rejects
 *   rejects the returned promise.
 *
 * @param turtle - The Turtle document to read.
 * @returns One `subject predicate object` line per triple, sorted.
 */
export default async function readTriples(turtle: string): Promise<string[]> {
  const store = await createStore({ sources: [{ content: turtle }] });
  try {
    const result = await store.query(
      sparql`SELECT ?s ?p ?o WHERE { ?s ?p ?o }`,
    );
    if (result.type !== "select") return [];
    return result.termBindings
      .map((row) => [row.s, row.p, row.o].map(writeTerm).join(" "))
      .sort();
  } finally {
    store.dispose();
  }
}
