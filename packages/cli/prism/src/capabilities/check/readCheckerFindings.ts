import { CHECK_BOUNDS, CHECK_RULES } from "./constants.js";
import type { CheckFinding } from "./types.js";

/** A positive whole number, or nothing. */
const readPosition = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;

/** The finding saying the checker answered something that is not a finding. */
const reportMalformed = (file: string, what: string): CheckFinding => ({
  severity: "failure",
  message: `the checker returned ${what}`,
  rule: CHECK_RULES.malformed,
  file,
});

/**
 * Read what a checker returned for one file, at the boundary: only a list is
 * accepted, and only the fields `check` knows are kept from each entry. An
 * entry without a known severity or a message fails the check rather than
 * passing silently; a message is cut at the bound on its length; a line or
 * column that is not a whole number from 1 is dropped, and so is a column
 * without a line.
 *
 * @param result - What the checker returned.
 * @param file - The file it was handed, relative to the workspace.
 * @returns The findings, each naming `file`.
 */
export default function readCheckerFindings(
  result: unknown,
  file: string,
): CheckFinding[] {
  if (!Array.isArray(result))
    return [reportMalformed(file, "no list of findings")];
  return result.map((entry: unknown): CheckFinding => {
    const { severity, message, rule, line, column } = (entry ?? {}) as Record<
      string,
      unknown
    >;
    if (severity !== "failure" && severity !== "warning") {
      return reportMalformed(file, "a finding without a known severity");
    }
    if (typeof message !== "string") {
      return reportMalformed(file, "a finding without a message");
    }
    const at = readPosition(line);
    const col = at === undefined ? undefined : readPosition(column);
    return {
      severity,
      message:
        message.length > CHECK_BOUNDS.messageLength
          ? `${message.slice(0, CHECK_BOUNDS.messageLength)}…`
          : message,
      ...(typeof rule === "string" ? { rule } : {}),
      file,
      ...(at === undefined ? {} : { line: at }),
      ...(col === undefined ? {} : { column: col }),
    };
  });
}
