import type { Term } from "../types.js";
import compileCount from "./compileCount.js";
import compileValueFilter from "./compileValueFilter.js";
import { RDF_REIFIES, SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readParameter from "./readParameter.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

// The shape-based and logical components: value nodes judged by whether
// they conform to other shapes.

/**
 * Refuse a shape-valued parameter whose value is a literal: no literal is a
 * shape, and reading it as one would make every value node fail.
 *
 * @throws When the value is a literal.
 */
function requireShape(scope: ReadScope, parameter: string, value: Term): void {
  if (value.termType === "Literal") {
    throw new Error(
      `SHACL: ${formatTerm(scope.shape)} has sh:${parameter} ${formatTerm(value)}, but sh:${parameter} needs a shape (an IRI or a blank node)`,
    );
  }
}

/** `sh:node`: each value node conforms to the shape. */
export function readNode(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "node",
    "NodeConstraintComponent",
    (value) => {
      requireShape(scope, "node", value);
      const key = scope.registerShape(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) => `!(${compile.compileConforms(key, v)})`,
        );
    },
    (value) => [value],
  );
}

/** `sh:not`: no value node conforms to the shape. */
export function readNot(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "not",
    "NotConstraintComponent",
    (value) => {
      requireShape(scope, "not", value);
      const key = scope.registerShape(value);
      return (compile) =>
        compileValueFilter(compile, (v) => compile.compileConforms(key, v));
    },
    (value) => [value],
  );
}

/** Reads a list-taking logical component; `test` gets one conformance expression per member. */
function readLogical(
  scope: ReadScope,
  parameter: string,
  component: string,
  test: (conforms: string[]) => string,
): ConstraintDraft[] {
  const membersOf = (value: Term) => {
    const members = scope.readList(value);
    if (!members) {
      throw new Error(
        `SHACL: sh:${parameter} needs a list, got ${formatTerm(value)}`,
      );
    }
    return members;
  };
  return readParameter(
    scope,
    parameter,
    component,
    (value) => {
      const keys = membersOf(value).map((member) =>
        scope.registerShape(member),
      );
      return (compile) =>
        compileValueFilter(compile, (v) =>
          test(keys.map((key) => compile.compileConforms(key, v))),
        );
    },
    membersOf,
  );
}

/**
 * `sh:and`: each value node conforms to all the shapes. A conformance
 * check that appears twice is written once, since `&&` is idempotent.
 */
export function readAnd(scope: ReadScope): ConstraintDraft[] {
  return readLogical(scope, "and", "AndConstraintComponent", (conforms) =>
    conforms.length === 0
      ? "false"
      : `!(${[...new Set(conforms)].map((c) => `(${c})`).join(" && ")})`,
  );
}

/**
 * `sh:or`: each value node conforms to at least one of the shapes. A
 * conformance check that appears twice is written once, since `||` is
 * idempotent.
 */
export function readOr(scope: ReadScope): ConstraintDraft[] {
  return readLogical(scope, "or", "OrConstraintComponent", (conforms) =>
    conforms.length === 0
      ? "true"
      : `!(${[...new Set(conforms)].map((c) => `(${c})`).join(" || ")})`,
  );
}

/** `sh:xone`: each value node conforms to exactly one of the shapes. */
export function readXone(scope: ReadScope): ConstraintDraft[] {
  return readLogical(scope, "xone", "XoneConstraintComponent", (conforms) =>
    conforms.length === 0
      ? "true"
      : `(${conforms.map((c) => `IF(${c}, 1, 0)`).join(" + ")}) != 1`,
  );
}

/** `sh:someValue`: at least one value node conforms to the shape. */
export function readSomeValue(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "someValue",
    "SomeValueConstraintComponent",
    (value) => {
      const key = scope.registerShape(value);
      return (compile) =>
        compileCount(
          compile,
          (n) => `${n} = 0`,
          (v) => compile.compileConforms(key, v),
        );
    },
    (value) => [value],
  );
}

/**
 * `sh:reifierShape` with optional `sh:reificationRequired`: every reifier of
 * a triple from the focus node to a value node conforms to the shape, and,
 * when required, there is at least one. One result per failing reifier.
 */
export function readReifierShape(scope: ReadScope): ConstraintDraft[] {
  const [required] = scope.graph.findObjects(
    scope.shape,
    `${SH}reificationRequired`,
  );
  const { path } = scope;
  return readParameter(
    scope,
    "reifierShape",
    "ReifierShapeConstraintComponent",
    (value) => {
      const key = scope.registerShape(value);
      if (path?.kind !== "predicate") {
        throw new Error(
          "SHACL: sh:reifierShape needs a property shape whose path is an IRI",
        );
      }
      return (compile) => {
        const { pattern, variable } = compile.bindValueNodes();
        const reifier = compile.createVariable();
        const anyReifier = compile.createVariable();
        const triple = `<<( ${compile.focus} <${path.iri}> ${variable} )>>`;
        const missing =
          required?.value === "true"
            ? ` UNION { ${pattern} FILTER NOT EXISTS { ${anyReifier} <${RDF_REIFIES}> ${triple} } }`
            : "";
        return {
          pattern: `{ ${pattern} ${reifier} <${RDF_REIFIES}> ${triple} FILTER(!(${compile.compileConforms(key, reifier)})) }${missing}`,
          value: variable,
          keys: [reifier],
        };
      };
    },
    (value) => [value],
  ).map((draft) =>
    required
      ? {
          ...draft,
          triples: [
            ...draft.triples,
            { predicate: `${SH}reificationRequired`, object: required },
          ],
        }
      : draft,
  );
}
