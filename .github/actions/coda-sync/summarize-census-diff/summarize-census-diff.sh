#!/bin/bash
set -euo pipefail

# Writes what the sync changed in the anatomy census to the job summary: the
# trigger, the lines added and removed, and the head of the diff. Runs after
# the sync commit, so the change is HEAD against its parent, the checked-out
# commit. A notice annotation points to the summary from the run page.
#
# INPUTS:
# $1: trigger (required) - What started the sync.
# OUTPUTS:
# $GITHUB_STEP_SUMMARY: the census diff.

trigger="${1:?trigger argument is required}"
census="anatomies/census.json"
max_lines=200

read -r added removed _ <<< "$(git diff --numstat HEAD~1 HEAD -- "$census")"
diff="$(git diff HEAD~1 HEAD -- "$census")"
total="$(wc -l <<< "$diff")"

{
  echo "## Anatomy census changed"
  echo
  echo "The sync (trigger: ${trigger}) regenerated \`${census}\` in a pull request that merges itself without review: ${added:-0} lines added, ${removed:-0} removed."
  echo
  echo "This is the ordinary case: the Coda document is the editing surface for anatomies, so an edit there moves the counts and the register categories. Check that each new exception is one you would have accepted, and write its rationale."
  echo
  if [ "$total" -gt "$max_lines" ]; then
    echo "The first $max_lines of $total diff lines:"
    echo
  fi
  echo '```diff'
  head -n "$max_lines" <<< "$diff"
  echo '```'
} >> "$GITHUB_STEP_SUMMARY"

echo "::notice title=Anatomy census changed::The sync (${trigger}) changed ${census}: ${added:-0} lines added, ${removed:-0} removed. The diff is in the job summary."
