import type { Term } from "../types.js";
import { SH } from "./constants.js";
import type {
  CompileScope,
  ConstraintDraft,
  ReadScope,
  Violation,
} from "./types.js";

/**
 * Read the constraints a single-parameter component declares on a shape:
 * one constraint per value of `sh:<parameter>`.
 *
 * @param scope - The shape being read.
 * @param parameter - Local name of the parameter, e.g. `minCount`.
 * @param component - Local name of the component, e.g. `MinCountConstraintComponent`.
 * @param build - Turns a parameter value into the constraint's compiler.
 * @param references - Shape nodes the constraint refers to, for the recursion check.
 */
export default function readParameter(
  scope: ReadScope,
  parameter: string,
  component: string,
  build: (value: Term) => (compile: CompileScope) => Violation,
  references: (value: Term) => Term[] = () => [],
): ConstraintDraft[] {
  const predicate = `${SH}${parameter}`;
  return scope.graph.findObjects(scope.shape, predicate).map((value) => ({
    component: `${SH}${component}`,
    triples: [{ predicate, object: value }],
    references: references(value).map((term) => scope.registerShape(term)),
    compile: build(value),
  }));
}
