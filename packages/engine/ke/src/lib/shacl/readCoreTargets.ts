import { SH } from "./constants.js";
import type { ReadScope, TargetModel } from "./types.js";

/**
 * Read the targets SHACL 1.0 and 1.2 share: node, class, subjects-of and
 * objects-of targets, plus the implicit class target of a shape that is
 * also a class.
 */
export default function readCoreTargets(
  scope: ReadScope,
  implicitClass: boolean,
): TargetModel[] {
  const { graph, shape } = scope;
  const values = (name: string) => graph.findObjects(shape, `${SH}${name}`);
  const iris = (name: string) =>
    values(name).filter((term) => term.termType === "NamedNode");
  return [
    ...values("targetNode")
      .filter((node) => node.termType !== "BlankNode")
      .map((node): TargetModel => ({ kind: "node", node })),
    ...iris("targetClass").map(
      (term): TargetModel => ({ kind: "class", class: term.value }),
    ),
    ...(implicitClass && shape.termType === "NamedNode"
      ? [{ kind: "class", class: shape.value } as TargetModel]
      : []),
    ...iris("targetSubjectsOf").map(
      (term): TargetModel => ({ kind: "subjectsOf", predicate: term.value }),
    ),
    ...iris("targetObjectsOf").map(
      (term): TargetModel => ({ kind: "objectsOf", predicate: term.value }),
    ),
  ];
}
