/**
 * The named graph a store's definitions (ontologies and shapes) are loaded
 * into, when the caller wants consumers to tell them from data: load each
 * definitions source with `{ path, graph: DEFINITIONS_GRAPH }`. The store
 * treats it as any other graph (it is part of the default graph); a
 * consumer reads it to take what describes classes and properties from the
 * definitions alone, whatever the data says about the same IRIs.
 *
 * A Turtle, N-Triples or RDF/XML source names no graph, so such a data file
 * never writes into this graph: only a source the store's configuration
 * loads into it does, an N-Quads source whose statements name it, or a dump
 * that holds quads in it.
 */
export const DEFINITIONS_GRAPH = "urn:ke:definitions";
