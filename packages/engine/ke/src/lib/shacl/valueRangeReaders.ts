import compileValueFilter from "./compileValueFilter.js";
import formatTerm from "./formatTerm.js";
import readParameter from "./readParameter.js";
import requireSparqlTerm from "./requireSparqlTerm.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

// The value range components: each value node compares to a bound. A value
// that cannot be compared with the bound fails, as SHACL asks.

/** Reads one range component: the value must make `operator` with the bound true. */
function readRange(
  scope: ReadScope,
  parameter: string,
  component: string,
  operator: string,
): ConstraintDraft[] {
  return readParameter(scope, parameter, component, (bound) => {
    // A bound compares with a literal: an IRI or a blank node makes every
    // comparison an error, which would read as a result for every value.
    if (bound.termType !== "Literal") {
      throw new Error(
        `SHACL: ${formatTerm(scope.shape)} has sh:${parameter} ${formatTerm(bound)}, but sh:${parameter} needs a literal`,
      );
    }
    return (compile) =>
      compileValueFilter(
        compile,
        (v) =>
          `!COALESCE(${v} ${operator} ${requireSparqlTerm(compile, bound)}, false)`,
      );
  });
}

/** `sh:minExclusive`: each value node is greater than the bound. */
export function readMinExclusive(scope: ReadScope): ConstraintDraft[] {
  return readRange(
    scope,
    "minExclusive",
    "MinExclusiveConstraintComponent",
    ">",
  );
}

/** `sh:minInclusive`: each value node is greater than or equal to the bound. */
export function readMinInclusive(scope: ReadScope): ConstraintDraft[] {
  return readRange(
    scope,
    "minInclusive",
    "MinInclusiveConstraintComponent",
    ">=",
  );
}

/** `sh:maxExclusive`: each value node is less than the bound. */
export function readMaxExclusive(scope: ReadScope): ConstraintDraft[] {
  return readRange(
    scope,
    "maxExclusive",
    "MaxExclusiveConstraintComponent",
    "<",
  );
}

/** `sh:maxInclusive`: each value node is less than or equal to the bound. */
export function readMaxInclusive(scope: ReadScope): ConstraintDraft[] {
  return readRange(
    scope,
    "maxInclusive",
    "MaxInclusiveConstraintComponent",
    "<=",
  );
}
