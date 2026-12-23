#!/bin/bash
set -euo pipefail

# Writes what a passing sync still left out: a bypassed content-loss guard, and
# the rows or references the sync skipped.
#
# INPUTS:
# $1: allow_shrink (required) - "1" when the content-loss guards were bypassed.
# Reads: /tmp/sync-build.log.
# OUTPUTS:
# /tmp/sync-report.md: the report, carried into the pull request body.
# $GITHUB_STEP_SUMMARY: the same report.

allow_shrink="${1:?allow_shrink argument is required}"

{
  if [ "$allow_shrink" = 1 ]; then
    echo "### Synced with the content-loss guards bypassed (\`allow_shrink\`)"
    echo
  fi
  if grep -q '^Skipping' /tmp/sync-build.log; then
    echo "### Left out of \`data/\`"
    echo '```'
    grep '^Skipping' /tmp/sync-build.log
    echo '```'
    echo "Fix each row or reference named above in the source document."
  fi
} > /tmp/sync-report.md
cat /tmp/sync-report.md >> "$GITHUB_STEP_SUMMARY"
