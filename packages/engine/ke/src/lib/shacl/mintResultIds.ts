import { createHash } from "node:crypto";
import type { Term, ValidationReport } from "../types.js";
import compilePath from "./compilePath.js";
import { VALIDATION_RESULT } from "./constants.js";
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
 * `urn:ke:validation#result-<digest>`: a digest of the focus node, the
 * path, the component, the value, the source shape's stable identity, the
 * source constraint, the severity and the messages, with every blank node
 * read as `_`. The same data gives the same IRIs, and a result keeps its IRI
 * from one store to the next and while other results come and go. Results that differ
 * only in blank nodes are numbered in report order.
 */
export default function mintResultIds(
  report: ValidationReport,
): ValidationReport {
  const seen = new Map<string, number>();
  return {
    ...report,
    results: report.results.map((result) => {
      const digest = createHash("sha256")
        .update(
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
        .digest("hex")
        .slice(0, 32);
      const repeat = seen.get(digest) ?? 0;
      seen.set(digest, repeat + 1);
      const id = `${VALIDATION_RESULT}${repeat === 0 ? digest : `${digest}-${repeat}`}`;
      return { ...result, id };
    }),
  };
}
