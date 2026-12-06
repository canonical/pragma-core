import checkText from "./checkText.js";
import type { AnatomyFinding, AnatomySource } from "./types.js";

/**
 * Check anatomy text against the anatomy language, and return what was found
 * without reading or printing anything: no finding when the text parses the
 * way every consumer of an anatomy parses it, otherwise the first problem,
 * with the rule it breaks and, when the YAML can say, its line and column.
 *
 * @param source - The text; its `file` is the caller's own and is not read.
 * @returns At most one finding.
 */
export default function check(source: AnatomySource): AnatomyFinding[] {
  const problem = checkText(source.text);
  if (problem === undefined) return [];
  return [
    {
      severity: "failure",
      message: problem.message,
      rule: problem.rule,
      ...(problem.line === undefined
        ? {}
        : { line: problem.line, column: problem.col }),
    },
  ];
}
