import compilePath from "../../lib/shacl/compilePath.js";
import { RDF_TYPE, SH } from "../../lib/shacl/constants.js";
import formatTerm from "../../lib/shacl/formatTerm.js";
import type { Term, ValidationReport } from "../../lib/types.js";
import { MATCH_FIELDS } from "./constants.js";
import formatResultLine from "./formatResultLine.js";

/**
 * The canonical lines of a report `store.validate()` returned, written as
 * the RDF report it stands for, in the form `formatExpectedReport` gives
 * the expected report. A result keeps a message only when an expected
 * result that matches it on every other compared predicate has that
 * message, as the suite asks; `expectedMessages` holds those messages by
 * the line of the other predicates.
 */
export default function formatActualReport(
  report: ValidationReport,
  expectedMessages: Map<string, Set<string>>,
): string[] {
  const lines = [
    `conforms=${report.conforms}`,
    ...(report.conformanceDisallows ?? []).map(
      (severity) => `disallows=<${severity}>`,
    ),
  ];
  const iri = (value: string) => [`<${value}>`];
  const term = (value: Term | undefined) => (value ? [formatTerm(value)] : []);
  for (const result of report.results) {
    const values: Record<string, string[]> = {
      [RDF_TYPE]: [`<${SH}ValidationResult>`],
      [`${SH}focusNode`]: term(result.focus),
      [`${SH}resultPath`]: result.path ? [compilePath(result.path)] : [],
      [`${SH}resultSeverity`]: iri(result.severity),
      [`${SH}sourceConstraint`]: term(result.sourceConstraint),
      [`${SH}sourceConstraintComponent`]: iri(result.component),
      [`${SH}sourceShape`]: term(result.sourceShape),
      [`${SH}value`]: term(result.value),
    };
    const read = (field: string) => values[field] as string[];
    const kept = expectedMessages.get(formatResultLine(read, MATCH_FIELDS));
    values[`${SH}resultMessage`] = result.messages
      .map(formatTerm)
      .filter((message) => kept?.has(message));
    lines.push(formatResultLine(read));
  }
  return lines.sort();
}
