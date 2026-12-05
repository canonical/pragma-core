import { createHash } from "node:crypto";
import type { Quad, ShaclPath, Term, ValidationReport } from "../types.js";
import {
  RDF_FIRST,
  RDF_NIL,
  RDF_REST,
  RDF_TYPE,
  SH,
  VALIDATION_REPORT,
  VALIDATION_RESULT,
  XSD_BOOLEAN,
} from "./constants.js";
import readResultKey from "./readResultKey.js";

/** A blank-node label in N-Triples form, as the result key spells it. */
const BLANK_LABEL = /_:[^\s>"]+/g;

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
 * The triples of a validation report in the SHACL results vocabulary: one
 * `sh:ValidationReport` with `sh:conforms`, and per result a
 * `sh:ValidationResult` with its focus node, path, value, source shape,
 * source constraint, component, severity and messages.
 *
 * Results are IRIs minted from a digest of the fields that tell them apart,
 * with every blank node left out of the digest: a reload gives blank nodes
 * new labels, and a result keeps its IRI across reloads and while other
 * results come and go. Results that differ only in blank nodes are numbered
 * in report order. The triples refer to the store's own blank nodes (a
 * property shape, a blank focus node) by their labels, which are stable
 * within one load only.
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
  const seen = new Map<string, number>();
  for (const result of report.results) {
    const digest = createHash("sha256")
      .update(readResultKey(result).join("\u0000").replace(BLANK_LABEL, "_:"))
      .digest("hex")
      .slice(0, 32);
    const repeat = seen.get(digest) ?? 0;
    seen.set(digest, repeat + 1);
    const id = repeat === 0 ? digest : `${digest}-${repeat}`;
    const node = iri(`${VALIDATION_RESULT}${id}`);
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
    if (result.sourceConstraint)
      add("sourceConstraint", result.sourceConstraint);
    add("resultSeverity", iri(result.severity));
    for (const message of result.messages) add("resultMessage", message);
  }
  return triples;
}
