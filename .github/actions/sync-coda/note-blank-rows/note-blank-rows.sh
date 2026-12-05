#!/bin/bash
set -euo pipefail

# Notes in the run summary the blank rows the row filters excluded. Blank rows
# are routine, so they never fail the sync, but they are not left invisible.
#
# Reads: /tmp/sync-build.log.
# OUTPUTS:
# $GITHUB_STEP_SUMMARY: the note, when there are blank rows.

line=$(grep -F "Rows excluded by a row filter" -m 1 /tmp/sync-build.log 2>/dev/null || true)
if [ -n "$line" ]; then
  {
    echo "## 🧹 Blank rows in the source document"
    echo
    echo "$line"
    echo
    echo "Nothing is wrong and nothing was lost. Deleting these rows in the source document is optional tidying."
  } >> "$GITHUB_STEP_SUMMARY"
fi
