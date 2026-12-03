import compileCount from "./compileCount.js";
import { SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readCount from "./readCount.js";
import readParameter from "./readParameter.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

// The cardinality components: how many value nodes there are, or how many
// of them conform to a shape.

/** `sh:minCount`: there are at least this many value nodes. */
export function readMinCount(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "minCount",
    "MinCountConstraintComponent",
    (value) => {
      const min = readCount(value);
      return (compile) => compileCount(compile, (n) => `${n} < ${min}`);
    },
  );
}

/** `sh:maxCount`: there are at most this many value nodes. */
export function readMaxCount(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "maxCount",
    "MaxCountConstraintComponent",
    (value) => {
      const max = readCount(value);
      return (compile) => compileCount(compile, (n) => `${n} > ${max}`);
    },
  );
}

/**
 * `sh:qualifiedValueShape` with `sh:qualifiedMinCount` and/or
 * `sh:qualifiedMaxCount`: count the value nodes that conform to the shape
 * and, with `sh:qualifiedValueShapesDisjoint true`, to none of its siblings.
 */
export function readQualifiedValueShape(scope: ReadScope): ConstraintDraft[] {
  const { graph, shape } = scope;
  const [qualified] = graph.findObjects(shape, `${SH}qualifiedValueShape`);
  if (!qualified) return [];
  const [disjoint] = graph.findObjects(
    shape,
    `${SH}qualifiedValueShapesDisjoint`,
  );
  const siblings =
    disjoint?.value === "true"
      ? scope
          .readParents()
          .flatMap((parent) => graph.findObjects(parent, `${SH}property`))
          .flatMap((property) =>
            graph.findObjects(property, `${SH}qualifiedValueShape`),
          )
          .filter((sibling) => formatTerm(sibling) !== formatTerm(qualified))
      : [];
  const qualifiedKey = scope.registerShape(qualified);
  const siblingKeys = [
    ...new Set(siblings.map((sibling) => scope.registerShape(sibling))),
  ];
  const references = [qualifiedKey, ...siblingKeys];
  const triples = [
    { predicate: `${SH}qualifiedValueShape`, object: qualified },
    ...(disjoint
      ? [{ predicate: `${SH}qualifiedValueShapesDisjoint`, object: disjoint }]
      : []),
  ];

  const bounds = [
    ["qualifiedMinCount", "QualifiedMinCountConstraintComponent", "<"],
    ["qualifiedMaxCount", "QualifiedMaxCountConstraintComponent", ">"],
  ] as const;

  return bounds.flatMap(([parameter, component, operator]) =>
    graph.findObjects(shape, `${SH}${parameter}`).map((value) => {
      const bound = readCount(value);
      return {
        component: `${SH}${component}`,
        triples: [
          ...triples,
          { predicate: `${SH}${parameter}`, object: value },
        ],
        references,
        compile: (compile) =>
          compileCount(
            compile,
            (n) => `${n} ${operator} ${bound}`,
            (v) =>
              [
                compile.compileConforms(qualifiedKey, v),
                ...siblingKeys.map(
                  (key) => `!(${compile.compileConforms(key, v)})`,
                ),
              ].join(" && "),
          ),
      };
    }),
  );
}
