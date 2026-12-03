import compilePath from "../../src/lib/shacl/compilePath.js";
import { RDF_TYPE, SH } from "../../src/lib/shacl/constants.js";
import formatTerm from "../../src/lib/shacl/formatTerm.js";
import type { Term, ValidationReport } from "../../src/lib/types.js";
import formatResultLine from "./formatResultLine.js";

/**
 * The canonical lines of a report `store.validate()` returned, written as
 * the RDF report it stands for, in the form `formatExpectedReport` gives
 * the expected report. Messages are kept only when the expected report has
 * them, as the suite asks.
 */
export default function formatActualReport(
  report: ValidationReport,
  expectedMessages: Set<string>,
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
      [`${SH}resultMessage`]: result.messages
        .map(formatTerm)
        .filter((message) => expectedMessages.has(message)),
    };
    lines.push(formatResultLine((field) => values[field] as string[]));
  }
  return lines.sort();
}
