import { RESULT_FIELDS } from "./constants.js";

/**
 * The canonical line of one validation result: each compared predicate
 * with its values, sorted, so that equal results give equal lines. Only
 * `fields` are written, all the compared predicates by default.
 */
export default function formatResultLine(
  values: (predicate: string) => string[],
  fields: string[] = RESULT_FIELDS,
): string {
  return fields
    .map(
      (field) =>
        `${field.slice(field.lastIndexOf("#") + 1)}=${[...values(field)].sort().join(",")}`,
    )
    .join(" ");
}
