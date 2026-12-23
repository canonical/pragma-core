import { DEFINITIONS_GRAPH } from "../constants.js";
import type { Quad } from "../types.js";
import {
  OWL,
  OWL_IMPORTS,
  OWL_VERSION_IRI,
  RDF_FIRST,
  RDF_REIFIES,
  RDF_REST,
  RDF_TYPE,
  RDFS_CLASS,
  RDFS_LABEL,
  RDFS_SUBCLASS_OF,
  SH,
  VALIDATION_GRAPH,
} from "./constants.js";
import createGraphIndex from "./createGraphIndex.js";
import type { GraphIndex, Reification, SelectRunner } from "./types.js";

/**
 * Where a triple is read from: one graph only; or, when the store keeps
 * definitions apart, a subject described in the definitions graph from
 * that graph alone and every other subject from anywhere; or everywhere.
 */
const source = (
  graph: string | undefined,
  definitions: string | undefined,
  pattern: string,
  subject: string,
) => {
  if (graph) return `GRAPH <${graph}> { ${pattern} }`;
  if (definitions) {
    return `{ GRAPH <${definitions}> { ${pattern} } } UNION { ${pattern} FILTER NOT EXISTS { GRAPH <${definitions}> { ${subject} ?anyP ?anyO } } }`;
  }
  return pattern;
};

const triples = (
  graph: string | undefined,
  definitions: string | undefined,
) => `SELECT ?s ?p ?o WHERE {
  ${source(graph, definitions, "?s ?p ?o", "?s")}
  FILTER(!isIRI(?s) || !STRSTARTS(STR(?s), "${VALIDATION_GRAPH}#"))
  FILTER(STRSTARTS(STR(?p), "${SH}")
    || ?p IN (<${RDF_FIRST}>, <${RDF_REST}>, <${RDFS_SUBCLASS_OF}>, <${OWL_IMPORTS}>, <${OWL_VERSION_IRI}>)
    || (sameTerm(?p, <${RDF_TYPE}>) && isIRI(?o) && (STRSTARTS(STR(?o), "${SH}") || STRSTARTS(STR(?o), "${OWL}")
      || sameTerm(?o, <${RDFS_CLASS}>) || EXISTS { ?o <${RDFS_SUBCLASS_OF}>+ ?super }))
    || (sameTerm(?p, <${RDFS_LABEL}>) && EXISTS { ?s <${RDF_TYPE}> <${SH}PropertyGroup> }))
}`;

const reificationsOf = (
  graph: string | undefined,
  definitions: string | undefined,
) => `SELECT ?r ?s ?p ?o WHERE {
  ${source(graph, definitions, `?r <${RDF_REIFIES}> <<( ?s ?p ?o )>>`, "?s")}
  FILTER(STRSTARTS(STR(?p), "${SH}"))
}`;

/**
 * Read the part of a graph SHACL needs as its shapes graph: every triple
 * with a SHACL predicate, the list, subclass and import triples, the type
 * triples that name a class, the labels of property groups, and the
 * reifiers of SHACL triples; never the report nodes of a store that
 * validates itself (its validation graph is part of its default graph).
 *
 * With `graph`, from that graph only. Otherwise, when the store holds a
 * DEFINITIONS_GRAPH, a shape described there (with its property shapes,
 * constraint and list nodes) is read from it alone, and a reifier of one of
 * its triples counts only if it is there too: data can add shapes, never
 * alter, deactivate, condition or default one of the definitions'. The
 * schema compiler reads the definitions' shapes the same way.
 *
 * @note Impure — runs queries against the store behind `select`.
 */
export default function readShapesGraph(
  select: SelectRunner,
  graph?: string,
): GraphIndex {
  const definitions =
    graph === undefined &&
    select(
      `SELECT ?s WHERE { GRAPH <${DEFINITIONS_GRAPH}> { ?s ?p ?o } } LIMIT 1`,
    ).length > 0
      ? DEFINITIONS_GRAPH
      : undefined;
  const quads: Quad[] = [];
  for (const row of select(triples(graph, definitions))) {
    const { s, p, o } = row;
    if (s && p && o) quads.push({ subject: s, predicate: p, object: o });
  }
  const reifications: Reification[] = [];
  for (const row of select(reificationsOf(graph, definitions))) {
    const { r, s, p, o } = row;
    if (r && s && p && o) {
      reifications.push({
        reifier: r,
        subject: s,
        predicate: p.value,
        object: o,
      });
    }
  }
  return createGraphIndex(quads, reifications);
}
