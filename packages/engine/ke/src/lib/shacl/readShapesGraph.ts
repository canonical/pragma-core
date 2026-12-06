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

const triples = (graph: string | undefined) => `SELECT ?s ?p ?o WHERE {
  ${graph ? `GRAPH <${graph}> { ?s ?p ?o }` : "?s ?p ?o"}
  FILTER(!isIRI(?s) || !STRSTARTS(STR(?s), "${VALIDATION_GRAPH}#"))
  FILTER(STRSTARTS(STR(?p), "${SH}")
    || ?p IN (<${RDF_FIRST}>, <${RDF_REST}>, <${RDFS_SUBCLASS_OF}>, <${OWL_IMPORTS}>, <${OWL_VERSION_IRI}>)
    || (sameTerm(?p, <${RDF_TYPE}>) && isIRI(?o) && (STRSTARTS(STR(?o), "${SH}") || STRSTARTS(STR(?o), "${OWL}")
      || sameTerm(?o, <${RDFS_CLASS}>) || EXISTS { ?o <${RDFS_SUBCLASS_OF}>+ ?super }))
    || (sameTerm(?p, <${RDFS_LABEL}>) && EXISTS { ?s <${RDF_TYPE}> <${SH}PropertyGroup> }))
}`;

const reificationsOf = (
  graph: string | undefined,
) => `SELECT ?r ?s ?p ?o WHERE {
  ${graph ? `GRAPH <${graph}> { ?r <${RDF_REIFIES}> <<( ?s ?p ?o )>> }` : `?r <${RDF_REIFIES}> <<( ?s ?p ?o )>>`}
  FILTER(STRSTARTS(STR(?p), "${SH}"))
}`;

/**
 * Read the part of a graph SHACL needs as its shapes graph: every triple
 * with a SHACL predicate, the list, subclass and import triples, the type
 * triples that name a class, the labels of property groups, and the
 * reifiers of SHACL triples; never the report nodes of a store that
 * validates itself (its validation graph is part of its default graph).
 *
 * @note Impure — runs queries against the store behind `select`.
 */
export default function readShapesGraph(
  select: SelectRunner,
  graph?: string,
): GraphIndex {
  const quads: Quad[] = [];
  for (const row of select(triples(graph))) {
    const { s, p, o } = row;
    if (s && p && o) quads.push({ subject: s, predicate: p, object: o });
  }
  const reifications: Reification[] = [];
  for (const row of select(reificationsOf(graph))) {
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
