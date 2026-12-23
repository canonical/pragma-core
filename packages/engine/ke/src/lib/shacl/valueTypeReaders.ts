import compileValueFilter from "./compileValueFilter.js";
import {
  CASTABLE_DATATYPES,
  INTEGER_RANGES,
  RDF_TYPE,
  RDFS_SUBCLASS_OF,
  SH,
  XSD,
} from "./constants.js";
import readParameter from "./readParameter.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

// The value type components: each value node must be an instance of a
// class, a literal of a datatype, or a node of a kind.

/**
 * A boolean expression: the literal `v` matches the datatype and lies in
 * its lexical space, as far as the store can tell.
 *
 * The store keeps a valid literal of an integer type derived from
 * `xsd:integer` (such as `"7"^^xsd:byte`) as an `xsd:integer`, so for those
 * types an integer in the type's range matches too; out-of-range values
 * still fail, but a plain `xsd:integer` in range passes.
 */
function compileDatatypeMatch(datatype: string, v: string): string {
  const typed = `sameTerm(DATATYPE(${v}), <${datatype}>)`;
  if (CASTABLE_DATATYPES.includes(datatype)) {
    return `(${typed} && COALESCE(isLiteral(<${datatype}>(STR(${v}))), false))`;
  }
  const range = INTEGER_RANGES[datatype];
  if (!range) return typed;
  const [min, max] = range;
  const integer = `<${XSD}integer>(STR(${v}))`;
  const bounds = [
    min === undefined ? `isLiteral(${integer})` : `${integer} >= ${min}`,
    ...(max === undefined ? [] : [`${integer} <= ${max}`]),
  ].join(" && ");
  return `((${typed} || sameTerm(DATATYPE(${v}), <${XSD}integer>)) && COALESCE(${bounds}, false))`;
}

const NODE_KIND_TESTS: Record<string, (value: string) => string> = {
  [`${SH}IRI`]: (v) => `isIRI(${v})`,
  [`${SH}BlankNode`]: (v) => `isBlank(${v})`,
  [`${SH}Literal`]: (v) => `isLiteral(${v})`,
  [`${SH}BlankNodeOrIRI`]: (v) => `isBlank(${v}) || isIRI(${v})`,
  [`${SH}BlankNodeOrLiteral`]: (v) => `isBlank(${v}) || isLiteral(${v})`,
  [`${SH}IRIOrLiteral`]: (v) => `isIRI(${v}) || isLiteral(${v})`,
  [`${SH}TripleTerm`]: (v) => `isTRIPLE(${v})`,
};

/** `sh:class`: each value node is a SHACL instance of one of the classes. */
export function readClass(scope: ReadScope): ConstraintDraft[] {
  return readParameter(scope, "class", "ClassConstraintComponent", (value) => {
    const classes = scope.readUnion(value);
    return (compile) =>
      compileValueFilter(compile, (v) => {
        if (classes.length === 0) return "true";
        const instanceOf = classes
          .map(
            (c) => `{ ${v} <${RDF_TYPE}>/<${RDFS_SUBCLASS_OF}>* <${c.value}> }`,
          )
          .join(" UNION ");
        return `isLiteral(${v}) || NOT EXISTS { ${instanceOf} }`;
      });
  });
}

/**
 * `sh:datatype`: each value node is a literal of one of the datatypes and,
 * for the datatypes the store can cast, lies in its lexical space.
 */
export function readDatatype(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "datatype",
    "DatatypeConstraintComponent",
    (value) => {
      const datatypes = scope.readUnion(value);
      return (compile) =>
        compileValueFilter(compile, (v) => {
          const matches = datatypes.map((datatype) =>
            compileDatatypeMatch(datatype.value, v),
          );
          return `!isLiteral(${v}) || !(${matches.join(" || ") || "false"})`;
        });
    },
  );
}

/** `sh:nodeKind`: each value node is of one of the node kinds. */
export function readNodeKind(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "nodeKind",
    "NodeKindConstraintComponent",
    (value) => {
      const tests = scope.readUnion(value).map((kind) => {
        const test = NODE_KIND_TESTS[kind.value];
        if (!test || !scope.nodeKinds.includes(kind.value)) {
          throw new Error(`SHACL: ${kind.value} is not a node kind`);
        }
        return test;
      });
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `!(${tests.map((test) => `(${test(v)})`).join(" || ") || "false"})`,
        );
    },
  );
}
