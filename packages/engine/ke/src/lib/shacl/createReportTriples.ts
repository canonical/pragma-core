import type { Quad, ShaclPath, Term, ValidationReport } from "../types.js";
import {
  RDF_FIRST,
  RDF_NIL,
  RDF_REST,
  RDF_TYPE,
  SH,
  VALIDATION_ERROR,
  VALIDATION_REPORT,
  VALIDATION_RESULT,
  VALIDATION_SHAPE,
  XSD_BOOLEAN,
} from "./constants.js";

const iri = (value: string): Term => ({ termType: "NamedNode", value });
const sh = (name: string): Term => iri(`${SH}${name}`);

const PATH_PREDICATES = {
  inverse: "inversePath",
  zeroOrMore: "zeroOrMorePath",
  oneOrMore: "oneOrMorePath",
  zeroOrOne: "zeroOrOnePath",
} as const;

/**
 * The triples of a SHACL path as `sh:resultPath` states it. A complex path
 * is made of blank nodes, as SHACL requires; their labels extend `stem`, so
 * the same result always gives the same triples.
 */
function writePath(path: ShaclPath, stem: string, triples: Quad[]): Term {
  if (path.kind === "predicate") return iri(path.iri);
  const node: Term = { termType: "BlankNode", value: stem };
  if (path.kind === "sequence" || path.kind === "alternative") {
    let rest: Term = iri(RDF_NIL);
    for (let index = path.paths.length - 1; index >= 0; index--) {
      const cell: Term = { termType: "BlankNode", value: `${stem}l${index}` };
      triples.push(
        {
          subject: cell,
          predicate: iri(RDF_FIRST),
          object: writePath(
            path.paths[index] as ShaclPath,
            `${stem}m${index}`,
            triples,
          ),
        },
        { subject: cell, predicate: iri(RDF_REST), object: rest },
      );
      rest = cell;
    }
    if (path.kind === "sequence") return rest;
    triples.push({
      subject: node,
      predicate: sh("alternativePath"),
      object: rest,
    });
    return node;
  }
  triples.push({
    subject: node,
    predicate: sh(PATH_PREDICATES[path.kind]),
    object: writePath(path.path, `${stem}p`, triples),
  });
  return node;
}

/**
 * The triples of a recorded run in the SHACL results vocabulary: one
 * `sh:ValidationReport` with `sh:conforms` (and `urn:ke:validation#error`
 * when the run could not complete), and per result a `sh:ValidationResult`
 * under its minted IRI (`mintResultIds`) with its focus node, path, value,
 * source shape, source constraint, component, severity and messages, plus
 * `urn:ke:validation#shape`: the source shape's stable identity, which a
 * query can group by across loads where `sh:sourceShape` is a blank node.
 * A complex path is made of blank nodes, as SHACL requires, with labels
 * derived from the result's IRI.
 */
export default function createReportTriples(report: ValidationReport): Quad[] {
  const reportNode = iri(VALIDATION_REPORT);
  const triples: Quad[] = [
    {
      subject: reportNode,
      predicate: iri(RDF_TYPE),
      object: sh("ValidationReport"),
    },
    {
      subject: reportNode,
      predicate: sh("conforms"),
      object: {
        termType: "Literal",
        value: String(report.conforms),
        datatype: XSD_BOOLEAN,
      },
    },
  ];
  if (report.error !== undefined) {
    triples.push({
      subject: reportNode,
      predicate: iri(VALIDATION_ERROR),
      object: { termType: "Literal", value: report.error },
    });
  }
  for (const result of report.results) {
    // A recorded run's results carry their IRIs (mintResultIds).
    const node = iri(result.id as string);
    const id = (result.id as string).slice(VALIDATION_RESULT.length);
    const add = (predicate: string, object: Term) =>
      triples.push({ subject: node, predicate: sh(predicate), object });
    triples.push(
      { subject: reportNode, predicate: sh("result"), object: node },
      {
        subject: node,
        predicate: iri(RDF_TYPE),
        object: sh("ValidationResult"),
      },
    );
    add("focusNode", result.focus);
    if (result.path)
      add("resultPath", writePath(result.path, `ke${id}`, triples));
    if (result.value) add("value", result.value);
    add("sourceConstraintComponent", iri(result.component));
    add("sourceShape", result.sourceShape);
    triples.push({
      subject: node,
      predicate: iri(VALIDATION_SHAPE),
      object: iri(result.sourceShapeId),
    });
    if (result.sourceConstraint)
      add("sourceConstraint", result.sourceConstraint);
    add("resultSeverity", iri(result.severity));
    for (const message of result.messages) add("resultMessage", message);
  }
  return triples;
}
