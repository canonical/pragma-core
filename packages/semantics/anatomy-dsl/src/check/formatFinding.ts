/**
 * Spell a problem as the command prints it: the file, then its line and
 * column when known, then the message.
 */
export default function formatFinding(finding: {
  readonly file: string;
  readonly message: string;
  readonly line?: number;
  readonly column?: number;
}): string {
  const at =
    finding.line === undefined ? "" : `:${finding.line}:${finding.column}`;
  return `${finding.file}${at}: ${finding.message}`;
}
