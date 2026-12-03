import type { Term } from "../types.js";
import formatTerm from "./formatTerm.js";

/**
 * Read a non-negative integer parameter value, such as `sh:minCount 1`.
 *
 * @throws When the value is not a literal holding a non-negative integer.
 */
export default function readCount(term: Term): number {
  const count = Number(term.value);
  if (term.termType !== "Literal" || !Number.isInteger(count) || count < 0) {
    throw new Error(`SHACL: ${formatTerm(term)} is not a non-negative integer`);
  }
  return count;
}
