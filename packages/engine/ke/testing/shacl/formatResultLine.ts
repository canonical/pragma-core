import { RDF_TYPE, SH } from "../../src/lib/shacl/constants.js";

/** The predicates of a result the test suite compares, in canonical order. */
const FIELDS = [
  RDF_TYPE,
  `${SH}focusNode`,
  `${SH}resultPath`,
  `${SH}resultSeverity`,
  `${SH}sourceConstraint`,
  `${SH}sourceConstraintComponent`,
  `${SH}sourceShape`,
  `${SH}value`,
  `${SH}resultMessage`,
];

/**
 * The canonical line of one validation result: each compared predicate
 * with its values, sorted, so that equal results give equal lines.
 */
export default function formatResultLine(
  values: (predicate: string) => string[],
): string {
  return FIELDS.map(
    (field) =>
      `${field.slice(field.lastIndexOf("#") + 1)}=${[...values(field)].sort().join(",")}`,
  ).join(" ");
}
