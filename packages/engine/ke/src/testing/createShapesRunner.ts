import createStore from "../lib/createStore.js";
import type { SelectRunner } from "../lib/shacl/types.js";
import { sparql } from "../lib/sparql.js";
import loadEngine from "../node/loadEngine.js";
import { SHACL_PREFIXES } from "./fixtures.js";
import { expectSelect } from "./narrow.js";

/**
 * Create a runner over a shapes graph in Turtle, with the usual SHACL test
 * prefixes declared, that has no definitions graph and no reifier: it answers
 * the query for every triple, and any other query with no rows.
 *
 * @note Impure — creates an Oxigraph store, and releases it.
 */
export default async function createShapesRunner(
  ttl: string,
): Promise<SelectRunner> {
  using store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  const triples = expectSelect(
    await store.query(sparql`SELECT ?s ?p ?o WHERE { ?s ?p ?o }`),
  );
  return (query) =>
    query.startsWith("SELECT ?s ?p ?o") ? triples.termBindings : [];
}
