import createGraphIndex from "../../src/lib/shacl/createGraphIndex.js";
import type { GraphIndex, Reification } from "../../src/lib/shacl/types.js";
import type { SPARQL, Store } from "../../src/lib/types.js";

/**
 * Index every triple of a store, and every reifier, to walk manifests,
 * expected reports and shapes with the blank node labels the store gave
 * them.
 *
 * @note Impure — queries the store.
 */
export default async function readTurtleIndex(
  store: Store,
): Promise<GraphIndex> {
  const triples = await store.query(
    "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }" as SPARQL<"CONSTRUCT">,
  );
  const reifiers = await store.query(
    "SELECT ?r ?s ?p ?o WHERE { ?r <http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies> <<( ?s ?p ?o )>> }" as SPARQL<"SELECT">,
  );
  // The query binds all four variables in every row.
  const reifications = reifiers.termBindings.map((row) => ({
    reifier: row.r,
    subject: row.s,
    predicate: row.p?.value,
    object: row.o,
  })) as Reification[];
  return createGraphIndex(triples.quads, reifications);
}
