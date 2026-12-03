import compileValueFilter from "./compileValueFilter.js";
import { RDF_FIRST, RDF_NIL, RDF_REST } from "./constants.js";
import readCount from "./readCount.js";
import readParameter from "./readParameter.js";
import type { CompileScope, ConstraintDraft, ReadScope } from "./types.js";

// The list components: each value node must be a SHACL list, and its
// members or length must meet the constraint.

const FIRST = `<${RDF_FIRST}>`;
const REST = `<${RDF_REST}>`;
const NIL = `<${RDF_NIL}>`;

/**
 * A boolean expression: `v` is a SHACL list. Each node of the chain has one
 * `rdf:first` and one `rdf:rest`, the chain reaches `rdf:nil` without a
 * cycle, and `rdf:nil` itself has neither.
 */
function compileIsList(compile: CompileScope, v: string): string {
  const [node, a, b, any] = [
    compile.createVariable(),
    compile.createVariable(),
    compile.createVariable(),
    compile.createVariable(),
  ];
  const chain = `${v} ${REST}* ${node} FILTER(!sameTerm(${node}, ${NIL}))`;
  return `(!isLiteral(${v})
    && NOT EXISTS { ${NIL} ${FIRST}|${REST} ${any} }
    && (sameTerm(${v}, ${NIL}) || (
      EXISTS { ${v} ${REST}+ ${NIL} }
      && NOT EXISTS { ${chain} FILTER NOT EXISTS { ${node} ${FIRST} ${any} } }
      && NOT EXISTS { ${chain} FILTER NOT EXISTS { ${node} ${REST} ${any} } }
      && NOT EXISTS { ${chain} ${node} ${FIRST} ${a}, ${b} FILTER(!sameTerm(${a}, ${b})) }
      && NOT EXISTS { ${chain} ${node} ${REST} ${a}, ${b} FILTER(!sameTerm(${a}, ${b})) }
      && NOT EXISTS { ${chain} ${node} ${REST}+ ${node} })))`;
}

/** A boolean expression: the list `v` has a length that makes `test` true. */
function compileLength(
  compile: CompileScope,
  v: string,
  test: (n: string) => string,
): string {
  const [node, length] = [compile.createVariable(), compile.createVariable()];
  return `EXISTS { { SELECT ${v} (COUNT(DISTINCT ${node}) AS ${length})
    WHERE { OPTIONAL { ${v} ${REST}* ${node} FILTER(!sameTerm(${node}, ${NIL})) } } GROUP BY ${v} }
    FILTER(${test(length)}) }`;
}

/** `sh:memberShape`: each value node is a list whose members all conform to the shape. */
export function readMemberShape(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "memberShape",
    "MemberShapeConstraintComponent",
    (value) => {
      const key = scope.registerShape(value);
      return (compile) =>
        compileValueFilter(compile, (v) => {
          const member = compile.createVariable();
          return `!${compileIsList(compile, v)}
            || EXISTS { ${v} ${REST}*/${FIRST} ${member} FILTER(!(${compile.compileConforms(key, member)})) }`;
        });
    },
    (value) => [value],
  );
}

/** `sh:minListLength`: each value node is a list with at least this many members. */
export function readMinListLength(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "minListLength",
    "MinListLengthConstraintComponent",
    (value) => {
      const min = readCount(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `!${compileIsList(compile, v)} || ${compileLength(compile, v, (n) => `${n} < ${min}`)}`,
        );
    },
  );
}

/** `sh:maxListLength`: each value node is a list with at most this many members. */
export function readMaxListLength(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "maxListLength",
    "MaxListLengthConstraintComponent",
    (value) => {
      const max = readCount(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `!${compileIsList(compile, v)} || ${compileLength(compile, v, (n) => `${n} > ${max}`)}`,
        );
    },
  );
}

/** `sh:uniqueMembers`: each value node is a list; with `true`, no member repeats. */
export function readUniqueMembers(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "uniqueMembers",
    "UniqueMembersConstraintComponent",
    (value) => {
      const active = value.value === "true";
      return (compile) =>
        compileValueFilter(compile, (v) => {
          const [one, other, member] = [
            compile.createVariable(),
            compile.createVariable(),
            compile.createVariable(),
          ];
          const repeats = active
            ? ` || EXISTS { ${v} ${REST}* ${one} . ${one} ${FIRST} ${member} .
              ${v} ${REST}* ${other} . ${other} ${FIRST} ${member} FILTER(!sameTerm(${one}, ${other})) }`
            : "";
          return `!${compileIsList(compile, v)}${repeats}`;
        });
    },
  );
}
