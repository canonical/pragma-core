import compileValueFilter from "./compileValueFilter.js";
import readParameter from "./readParameter.js";
import type {
  CompileScope,
  ConstraintDraft,
  ReadScope,
  Violation,
} from "./types.js";

// The property pair components: the value nodes compared with the values
// of a second path from the same focus node.

/** `sh:equals`: the value nodes and the values of the other path are the same set. */
export function readEquals(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "equals",
    "EqualsConstraintComponent",
    (value) => {
      const other = scope.readPairPath(value);
      return (compile): Violation => {
        const own = compile.bindValueNodes();
        const path = compile.compilePath(other);
        const result = compile.createVariable();
        const otherValue = compile.createVariable();
        return {
          pattern: `{ ${own.pattern} FILTER NOT EXISTS { ${compile.focus} ${path} ${own.variable} } BIND(${own.variable} AS ${result}) }
          UNION { ${compile.focus} ${path} ${otherValue}
            FILTER(!(${compile.isValueNode(otherValue)}))
            BIND(${otherValue} AS ${result}) }`,
          value: result,
        };
      };
    },
  );
}

/** Compiles a comparison between each value node and each value of the other path. */
function compileComparison(
  compile: CompileScope,
  other: string,
  test: (value: string, otherValue: string) => string,
  keyed: boolean,
): Violation {
  const own = compile.bindValueNodes();
  const otherValue = compile.createVariable();
  return {
    pattern: `${own.pattern} ${compile.focus} ${other} ${otherValue} FILTER(${test(own.variable, otherValue)})`,
    value: own.variable,
    keys: keyed ? [otherValue] : [],
  };
}

/** `sh:disjoint`: no value node is also a value of the other path. */
export function readDisjoint(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "disjoint",
    "DisjointConstraintComponent",
    (value) => {
      const other = scope.readPairPath(value);
      return (compile) =>
        compileComparison(
          compile,
          compile.compilePath(other),
          (v, o) => `sameTerm(${v}, ${o})`,
          false,
        );
    },
  );
}

/** `sh:lessThan`: each value node is less than every value of the other path. */
export function readLessThan(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "lessThan",
    "LessThanConstraintComponent",
    (value) => {
      const other = scope.readPairPath(value);
      return (compile) =>
        compileComparison(
          compile,
          compile.compilePath(other),
          (v, o) => `!COALESCE(${v} < ${o}, false)`,
          true,
        );
    },
  );
}

/** `sh:lessThanOrEquals`: each value node is at most every value of the other path. */
export function readLessThanOrEquals(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "lessThanOrEquals",
    "LessThanOrEqualsConstraintComponent",
    (value) => {
      const other = scope.readPairPath(value);
      return (compile) =>
        compileComparison(
          compile,
          compile.compilePath(other),
          (v, o) => `!COALESCE(${v} <= ${o}, false)`,
          true,
        );
    },
  );
}

/** `sh:subsetOf`: each value node is also a value of the other path. */
export function readSubsetOf(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "subsetOf",
    "SubsetOfConstraintComponent",
    (value) => {
      const other = scope.readPairPath(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `NOT EXISTS { ${compile.focus} ${compile.compilePath(other)} ${v} }`,
        );
    },
  );
}
