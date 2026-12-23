import type { Term } from "../types.js";
import {
  readMaxCount,
  readMinCount,
  readQualifiedValueShape,
} from "./cardinalityReaders.js";
import { RDFS_CLASS, SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import isInstanceOf from "./isInstanceOf.js";
import { readClosed, readHasValue, readIn } from "./otherReaders.js";
import {
  readDisjoint,
  readEquals,
  readLessThan,
  readLessThanOrEquals,
} from "./pairReaders.js";
import readCoreTargets from "./readCoreTargets.js";
import readSparql from "./readSparql.js";
import {
  readAnd,
  readNode,
  readNot,
  readOr,
  readXone,
} from "./shapeReaders.js";
import {
  readLanguageIn,
  readMaxLength,
  readMinLength,
  readPattern,
  readUniqueLang,
} from "./stringReaders.js";
import type { GraphIndex, ShaclProfile } from "./types.js";
import {
  readMaxExclusive,
  readMaxInclusive,
  readMinExclusive,
  readMinInclusive,
} from "./valueRangeReaders.js";
import { readClass, readDatatype, readNodeKind } from "./valueTypeReaders.js";

const sh = (name: string) => `${SH}${name}`;

/** Requires an IRI where SHACL 1.0 allows nothing else. */
function requireIri(term: Term, role: string): Term {
  if (term.termType !== "NamedNode") {
    throw new Error(
      `SHACL 1.0: ${role} must be an IRI, got ${formatTerm(term)}`,
    );
  }
  return term;
}

/**
 * The SHACL 1.0 profile: the W3C Recommendation of 2017.
 *
 * Every result makes a node non-conforming, whatever its severity.
 * Severities, messages and deactivation are read from shapes only (a
 * SPARQL constraint's results take its shape's severity), and
 * `sh:class`, `sh:datatype`, `sh:nodeKind` and the property pair parameters
 * take single IRIs. In a SPARQL constraint, `$currentShape` is the shape,
 * `$shapesGraph` is refused, `VALUES` is refused and every subquery must
 * project `$this`. Language tags compare without base direction, which
 * SHACL 1.0 does not know.
 */
const shacl10Profile: ShaclProfile = {
  name: "shacl-1.0",
  components: [
    { parameters: [sh("class")], read: readClass },
    { parameters: [sh("datatype")], read: readDatatype },
    { parameters: [sh("nodeKind")], read: readNodeKind },
    { parameters: [sh("minCount")], read: readMinCount },
    { parameters: [sh("maxCount")], read: readMaxCount },
    { parameters: [sh("minExclusive")], read: readMinExclusive },
    { parameters: [sh("minInclusive")], read: readMinInclusive },
    { parameters: [sh("maxExclusive")], read: readMaxExclusive },
    { parameters: [sh("maxInclusive")], read: readMaxInclusive },
    { parameters: [sh("minLength")], read: readMinLength },
    { parameters: [sh("maxLength")], read: readMaxLength },
    { parameters: [sh("pattern")], read: readPattern },
    { parameters: [sh("languageIn")], read: readLanguageIn },
    { parameters: [sh("uniqueLang")], read: readUniqueLang },
    { parameters: [sh("equals")], read: readEquals },
    { parameters: [sh("disjoint")], read: readDisjoint },
    { parameters: [sh("lessThan")], read: readLessThan },
    { parameters: [sh("lessThanOrEquals")], read: readLessThanOrEquals },
    { parameters: [sh("not")], read: readNot },
    { parameters: [sh("and")], read: readAnd },
    { parameters: [sh("or")], read: readOr },
    { parameters: [sh("xone")], read: readXone },
    { parameters: [sh("node")], read: readNode },
    {
      parameters: [
        sh("qualifiedValueShape"),
        sh("qualifiedMinCount"),
        sh("qualifiedMaxCount"),
      ],
      read: readQualifiedValueShape,
    },
    { parameters: [sh("closed"), sh("ignoredProperties")], read: readClosed },
    { parameters: [sh("hasValue")], read: readHasValue },
    { parameters: [sh("in")], read: readIn },
    { parameters: [sh("sparql")], read: readSparql },
  ],
  shapeClasses: [sh("NodeShape"), sh("PropertyShape")],
  shapeValued: [
    sh("node"),
    sh("not"),
    sh("property"),
    sh("qualifiedValueShape"),
  ],
  shapeListValued: [sh("and"), sh("or"), sh("xone")],
  targetPredicates: [
    sh("targetNode"),
    sh("targetClass"),
    sh("targetSubjectsOf"),
    sh("targetObjectsOf"),
  ],
  readTargets: readCoreTargets,
  isImplicitClass: (graph: GraphIndex, shape: Term) =>
    shape.termType === "NamedNode" &&
    isInstanceOf(graph, shape, RDFS_CLASS) &&
    (isInstanceOf(graph, shape, sh("NodeShape")) ||
      isInstanceOf(graph, shape, sh("PropertyShape"))),
  readConditions: () => [],
  readValues: () => ({ values: [], defaults: [] }),
  annotate: () => ({ messages: [], deactivated: false }),
  resolveDisallowed: (requested) => {
    if (requested !== undefined) {
      throw new Error("SHACL 1.0 has no conformance-disallow set");
    }
    return () => true;
  },
  readDefaultPrefixes: () => [],
  sparql: {
    forbidden: ["MINUS", "SERVICE", "VALUES"],
    preBound: ["this", "currentShape", "shapesGraph"],
    subqueriesProjectThis: true,
    bindShapeVariables: (shape) => ({
      currentShape:
        shape.termType === "NamedNode"
          ? { term: `<${shape.value}>` }
          : {
              refused: `uses $currentShape, which a query cannot name for the blank shape ${formatTerm(shape)}`,
            },
      shapesGraph: {
        refused:
          "uses $shapesGraph, which is not supported: the shapes graph is not a graph of the data",
      },
    }),
    readSeverity: () => undefined,
  },
  compileLanguageKey: (variable) => `LANG(${variable})`,
  readUnion: (_graph, term) => [requireIri(term, "the value")],
  readPairPath: (_graph, term) => ({
    kind: "predicate",
    iri: requireIri(term, "a property pair parameter").value,
  }),
  nodeKinds: [
    sh("IRI"),
    sh("BlankNode"),
    sh("Literal"),
    sh("BlankNodeOrIRI"),
    sh("BlankNodeOrLiteral"),
    sh("IRIOrLiteral"),
  ],
};

export default shacl10Profile;
