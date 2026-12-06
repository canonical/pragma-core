import type { Term, ValidationResult } from "../types.js";
import compilePath from "./compilePath.js";
import formatTerm from "./formatTerm.js";

/**
 * The fields that tell validation results apart, most significant first:
 * focus node, path, component, value, source shape (its stable identity,
 * never a blank-node label), source constraint, severity and messages.
 * Results are ordered by it; only results about different blank nodes
 * that say the same thing are ordered by a label, and they are alike.
 */
export default function readResultKey(result: ValidationResult): string[] {
  const term = (value: Term | undefined) => (value ? formatTerm(value) : "");
  return [
    term(result.focus),
    result.path ? compilePath(result.path) : "",
    result.component,
    term(result.value),
    result.sourceShapeId,
    term(result.sourceConstraint),
    result.severity,
    result.messages.map(formatTerm).join(" "),
  ];
}
