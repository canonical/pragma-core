#!/bin/bash
set -euo pipefail

# Names which fail-closed guard stopped the sync, in the job summary rather
# than only in the log: diagnosing a blocked sync means knowing the cause.
#
# Reads: /tmp/sync-build.log and /tmp/deletion-guard.log, when they exist.
# OUTPUTS:
# $GITHUB_STEP_SUMMARY: the cause, its advice and a log excerpt.
# $GITHUB_ENV: SYNC_FAILURE_CAUSE.

logs=$(cat /tmp/sync-build.log /tmp/deletion-guard.log 2>/dev/null || true)
match() { grep -qF "$1" <<< "$logs"; }
excerpt() { grep -F "$1" -m 1 -A "$2" <<< "$logs" || true; }

# Most specific cause first: a malformed row is the *reason* a later
# guard might also complain, so it must win the label.
if match "Malformed upstream row"; then
  icon="🧩"
  cause="Malformed upstream rows"
  advice="One or more rows have a \`uri\` that is present but malformed (a blank or dangling reference leaves empty dot-separated segments, e.g. \`ds:global..\`). Those rows cannot be emitted as valid Turtle, so their subjects are missing from \`data/\`. Fix the \`uri\` of each row named below in the source document. This is a defect at the source, not a threshold to raise."
  detail=$(excerpt "Malformed upstream row" 6)
elif match "Untypable upstream row"; then
  icon="🏷️"
  cause="Untypable upstream rows"
  advice="One or more rows have a name but no resolvable \`type\`, so they cannot be emitted and their subjects are missing from \`data/\`. A row with a name is a thing the document says exists — fill in the type of each row named below in the source document. Rows with no name at all are not affected: they are excluded by the table's row filter and are never a failure."
  detail=$(excerpt "Untypable upstream row" 6)
elif match "missing expected table"; then
  icon="📥"
  cause="A configured table is missing from the extract"
  advice="The extract did not return a table that \`source.json\` configures. Check the Coda API token and the table ids in \`source.json\`."
  detail=$(excerpt "missing expected table" 2)
elif match "produced rows but zero subjects"; then
  icon="📥"
  cause="A table produced rows but no subjects"
  advice="Every row of the named table failed URI or class resolution, which points at a broken mapping or a malformed extract payload."
  detail=$(excerpt "produced rows but zero subjects" 2)
elif match "Refusing to overwrite committed data"; then
  icon="📉"
  cause="The regenerated dataset would shrink"
  advice="The staged dataset is materially smaller than the committed one. If the shrink is intentional (e.g. a planned cleanup in Coda), re-run the manual sync workflow with \`allow_shrink\` enabled; otherwise investigate the extract before re-running."
  detail=$(excerpt "Refusing to overwrite committed data" 8)
elif match "Deletion guard FAILED"; then
  icon="📉"
  cause="The commit would lose committed content"
  advice="The staged diff deletes more of \`data/\` than it adds back, beyond the net-loss allowance. Content rewritten in place is allowed through, so this is a genuine loss. If it is intentional, re-run the manual sync workflow with \`allow_shrink\` enabled."
  detail=$(excerpt "Deletion guard FAILED" 6)
else
  icon="❓"
  cause="Unrecognised failure"
  advice="No fail-closed guard message was found in the logs, so the run failed somewhere else (install, network, git push). Read the step logs."
  detail=$(tail -n 20 <<< "$logs")
fi

{
  echo "## ${icon} Coda sync blocked: ${cause}"
  echo
  echo "\`data/\` on the default branch was left untouched."
  echo
  echo "${advice}"
  echo
  echo '```'
  echo "${detail}"
  echo '```'
} > /tmp/guard-summary.md
cat /tmp/guard-summary.md >> "$GITHUB_STEP_SUMMARY"
echo "SYNC_FAILURE_CAUSE=${cause}" >> "$GITHUB_ENV"
