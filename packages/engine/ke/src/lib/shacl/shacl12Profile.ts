import type { Term } from "../types.js";
import {
  readMaxCount,
  readMinCount,
  readQualifiedValueShape,
} from "./cardinalityReaders.js";
import {
  DEFAULT_DISALLOWED,
  OWL_ONTOLOGY,
  RDF_NIL,
  RDF_TYPE,
  RDFS_CLASS,
  RDFS_SUBCLASS_OF,
  SH,
} from "./constants.js";
import formatTerm from "./formatTerm.js";
import isInstanceOf from "./isInstanceOf.js";
import {
  readMaxListLength,
  readMemberShape,
  readMinListLength,
  readUniqueMembers,
} from "./listReaders.js";
import {
  readClosed,
  readClosedByTypes,
  readHasValue,
  readIn,
  readRootClass,
  readUniqueValuesFor,
} from "./otherReaders.js";
import {
  readDisjoint,
  readEquals,
  readLessThan,
  readLessThanOrEquals,
  readSubsetOf,
} from "./pairReaders.js";
import readCoreTargets from "./readCoreTargets.js";
import readList from "./readList.js";
import readPath from "./readPath.js";
import readSparql from "./readSparql.js";
import {
  readAnd,
  readNode,
  readNot,
  readOr,
  readReifierShape,
  readSomeValue,
  readXone,
} from "./shapeReaders.js";
import {
  readLanguageIn,
  readMaxLength,
  readMinLength,
  readPattern,
  readSingleLine,
  readUniqueLang,
} from "./stringReaders.js";
import type {
  GraphIndex,
  ReadScope,
  ShaclProfile,
  TargetModel,
} from "./types.js";
import {
  readMaxExclusive,
  readMaxInclusive,
  readMinExclusive,
  readMinInclusive,
} from "./valueRangeReaders.js";
import { readClass, readDatatype, readNodeKind } from "./valueTypeReaders.js";

const sh = (name: string) => `${SH}${name}`;

/** Whether a node is both a node shape and a class in the shapes graph. */
function isShapeClass(graph: GraphIndex, node: Term): boolean {
  return (
    isInstanceOf(graph, node, sh("ShapeClass")) ||
    (isInstanceOf(graph, node, RDFS_CLASS) &&
      isInstanceOf(graph, node, sh("NodeShape")))
  );
}

/**
 * The values of a shape for a node-expression predicate, which must all be
 * constants (IRIs and literals).
 *
 * @throws When a value is a blank node: a non-constant node expression, which
 * the validator does not evaluate. Skipping it would report false results.
 */
function readConstants(scope: ReadScope, predicate: string): Term[] {
  const values = scope.graph.findObjects(scope.shape, predicate);
  if (values.some((term) => term.termType === "BlankNode")) {
    throw new Error(
      `SHACL: ${formatTerm(scope.shape)} has a non-constant node expression in ${predicate.replace(SH, "sh:")}, which is not supported`,
    );
  }
  return values;
}

/**
 * Conditions of a shape: its `sh:condition` values, plus, for a condition
 * that is a node shape and a class, its superclasses that are too.
 */
function readConditions(scope: ReadScope): Term[] {
  const { graph } = scope;
  const found = new Map<string, Term>();
  const pending = graph.findObjects(scope.shape, sh("condition"));
  for (let condition = pending.pop(); condition; condition = pending.pop()) {
    const key = formatTerm(condition);
    if (found.has(key)) continue;
    found.set(key, condition);
    if (isShapeClass(graph, condition)) {
      pending.push(
        ...graph
          .findObjects(condition, RDFS_SUBCLASS_OF)
          .filter((parent) => isShapeClass(graph, parent)),
      );
    }
  }
  return [...found.values()];
}

/** Reads a SHACL list of IRIs, or a single IRI. */
function readUnion(graph: GraphIndex, term: Term): Term[] {
  if (term.termType === "NamedNode" && term.value !== RDF_NIL) return [term];
  const members = readList(graph, term);
  if (!members || members.some((member) => member.termType !== "NamedNode")) {
    throw new Error(
      `SHACL: ${formatTerm(term)} must be an IRI or a list of IRIs`,
    );
  }
  return members;
}

/**
 * The SHACL 1.2 Core profile, following the Working Draft.
 *
 * Results count against conformance only when their severity is in the
 * conformance-disallow set (by default `sh:Violation`, `sh:Warning` and
 * `sh:Info`). Constraints can carry their own severity, messages and
 * deactivation on reifiers of their triples. Shapes may have conditions,
 * constant `sh:values` and `sh:defaultValue`, where targets and explicit
 * `sh:shape` targets, and the list and pair components of 1.2 apply.
 * In a SPARQL constraint only `$this` is pre-bound (`$currentShape` and
 * `$shapesGraph` are plain variables), `VALUES` may not bind it, a subquery
 * that uses it has it projected, and the constraint node's own
 * `sh:severity` applies. Language tags compare with their base direction.
 */
const shacl12Profile: ShaclProfile = {
  name: "shacl-1.2",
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
    { parameters: [sh("singleLine")], read: readSingleLine },
    { parameters: [sh("languageIn")], read: readLanguageIn },
    { parameters: [sh("uniqueLang")], read: readUniqueLang },
    { parameters: [sh("memberShape")], read: readMemberShape },
    { parameters: [sh("minListLength")], read: readMinListLength },
    { parameters: [sh("maxListLength")], read: readMaxListLength },
    { parameters: [sh("uniqueMembers")], read: readUniqueMembers },
    { parameters: [sh("equals")], read: readEquals },
    { parameters: [sh("disjoint")], read: readDisjoint },
    { parameters: [sh("subsetOf")], read: readSubsetOf },
    { parameters: [sh("lessThan")], read: readLessThan },
    { parameters: [sh("lessThanOrEquals")], read: readLessThanOrEquals },
    { parameters: [sh("not")], read: readNot },
    { parameters: [sh("and")], read: readAnd },
    { parameters: [sh("or")], read: readOr },
    { parameters: [sh("xone")], read: readXone },
    { parameters: [sh("node")], read: readNode },
    { parameters: [sh("someValue")], read: readSomeValue },
    {
      parameters: [
        sh("qualifiedValueShape"),
        sh("qualifiedMinCount"),
        sh("qualifiedMaxCount"),
      ],
      read: readQualifiedValueShape,
    },
    {
      parameters: [sh("reifierShape"), sh("reificationRequired")],
      read: readReifierShape,
    },
    { parameters: [sh("closed"), sh("ignoredProperties")], read: readClosed },
    { parameters: [], read: readClosedByTypes },
    { parameters: [sh("hasValue")], read: readHasValue },
    { parameters: [sh("in")], read: readIn },
    { parameters: [sh("rootClass")], read: readRootClass },
    { parameters: [sh("uniqueValuesFor")], read: readUniqueValuesFor },
    { parameters: [sh("sparql")], read: readSparql },
  ],
  shapeClasses: [sh("NodeShape"), sh("PropertyShape"), sh("ShapeClass")],
  shapeValued: [
    sh("node"),
    sh("not"),
    sh("property"),
    sh("qualifiedValueShape"),
    sh("someValue"),
    sh("memberShape"),
    sh("reifierShape"),
    sh("condition"),
    sh("targetWhere"),
  ],
  shapeListValued: [sh("and"), sh("or"), sh("xone")],
  targetPredicates: [
    sh("targetNode"),
    sh("targetClass"),
    sh("targetSubjectsOf"),
    sh("targetObjectsOf"),
    sh("targetWhere"),
  ],
  readTargets: (scope, implicitClass) => {
    const { graph, shape } = scope;
    const extra: TargetModel[] = graph
      .findObjects(shape, sh("targetWhere"))
      .map((where) => ({ kind: "where", shape: scope.registerShape(where) }));
    if (shape.termType === "NamedNode") {
      extra.push({ kind: "explicit", shape: scope.registerShape(shape) });
    }
    return [...readCoreTargets(scope, implicitClass), ...extra];
  },
  isImplicitClass: (graph, shape) =>
    shape.termType === "NamedNode" &&
    (isInstanceOf(graph, shape, sh("ShapeClass")) ||
      (isInstanceOf(graph, shape, RDFS_CLASS) &&
        (isInstanceOf(graph, shape, sh("NodeShape")) ||
          isInstanceOf(graph, shape, sh("PropertyShape"))))),
  readConditions,
  readValues: (scope) => ({
    values: readConstants(scope, sh("values")),
    defaults: readConstants(scope, sh("defaultValue")),
  }),
  annotate: (scope, triples) => {
    const reifiers = triples.flatMap(({ predicate, object }) =>
      scope.graph.findReifiers(scope.shape, predicate, object),
    );
    const [severity] = reifiers.flatMap((reifier) =>
      scope.graph.findObjects(reifier, sh("severity")),
    );
    return {
      severity: severity?.value,
      messages: reifiers.flatMap((reifier) =>
        scope.graph.findObjects(reifier, sh("message")),
      ),
      deactivated: reifiers.some((reifier) =>
        scope.graph
          .findObjects(reifier, sh("deactivated"))
          .some((value) => value.value === "true"),
      ),
    };
  },
  resolveDisallowed: (requested) => {
    const set = new Set(requested ?? DEFAULT_DISALLOWED);
    return (severity) => set.has(severity);
  },
  readDefaultPrefixes: (graph) => [
    ...graph.findSubjects(RDF_TYPE, {
      termType: "NamedNode",
      value: sh("ShapesGraph"),
    }),
    ...graph.findSubjects(RDF_TYPE, {
      termType: "NamedNode",
      value: OWL_ONTOLOGY,
    }),
  ],
  sparql: {
    forbidden: ["MINUS", "SERVICE"],
    preBound: ["this"],
    subqueriesProjectThis: false,
    bindShapeVariables: () => ({}),
    readSeverity: (graph, constraint) =>
      graph.findObjects(constraint, sh("severity")).at(0)?.value,
  },
  compileLanguageKey: (variable) =>
    `CONCAT(LANG(${variable}), "--", COALESCE(LANGDIR(${variable}), ""))`,
  readUnion,
  readPairPath: readPath,
  nodeKinds: [
    sh("IRI"),
    sh("BlankNode"),
    sh("Literal"),
    sh("BlankNodeOrIRI"),
    sh("BlankNodeOrLiteral"),
    sh("IRIOrLiteral"),
    sh("TripleTerm"),
  ],
};

export default shacl12Profile;
