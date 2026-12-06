/**
 * The named graph a store's definitions (ontologies and shapes) are loaded
 * into, when the caller wants consumers to tell them from data: load each
 * definitions source with `{ path, graph: DEFINITIONS_GRAPH }`. The store
 * treats it as any other graph (it is part of the default graph); a
 * consumer reads it to take what describes classes and properties from the
 * definitions alone, whatever the data says about the same IRIs.
 *
 * A source is Turtle, N-Triples or RDF/XML, none of which can name a graph,
 * so a data file never writes into this graph: only a source the store's
 * configuration loads into it does, or a plugin through `ctx.load` (with
 * this `graph`) or `ctx.update`.
 */
export const DEFINITIONS_GRAPH = "urn:ke:definitions";
