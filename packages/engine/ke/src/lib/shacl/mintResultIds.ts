import type { Term, ValidationReport, ValidationResult } from "../types.js";
import compilePath from "./compilePath.js";
import { VALIDATION_RESULT } from "./constants.js";
import digestSha256 from "./digestSha256.js";
import formatTerm from "./formatTerm.js";

/** A term as the digest reads it: a blank node is `_`, as its label changes at every load. */
const spell = (term: Term | undefined): string =>
  term === undefined
    ? ""
    : term.termType === "BlankNode"
      ? "_"
      : formatTerm(term);

/**
 * Give every result of a run its IRI in the validation graph,
 * `urn:ke:validation#result-<digest>`: the first 32 hexadecimal digits of a
 * SHA-256 digest of the focus node, the
 * path, the component, the value, the source shape's stable identity, the
 * source constraint, the severity and the messages, with every blank node
 * read as `_`. The same data gives the same IRIs, and a result keeps its IRI
 * from one store to the next and while other results come and go. Results that differ
 * only in blank nodes are numbered in report order.
 *
 * @throws When there is a result and the platform has no `crypto.subtle`
 * (see `digestSha256`).
 */
export default async function mintResultIds(
  report: ValidationReport,
): Promise<ValidationReport> {
  const seen = new Map<string, number>();
  const results: ValidationResult[] = [];
  // One result at a time, so that repeats are numbered in report order.
  for (const result of report.results) {
    const digest = (
      await digestSha256(
        [
          spell(result.focus),
          result.path ? compilePath(result.path) : "",
          result.component,
          spell(result.value),
          result.sourceShapeId,
          spell(result.sourceConstraint),
          result.severity,
          result.messages.map(spell).join(" "),
        ].join("\u0000"),
      )
    ).slice(0, 32);
    const repeat = seen.get(digest) ?? 0;
    seen.set(digest, repeat + 1);
    const id = `${VALIDATION_RESULT}${repeat === 0 ? digest : `${digest}-${repeat}`}`;
    results.push({ ...result, id });
  }
  return { ...report, results };
}
