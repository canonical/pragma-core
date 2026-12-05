#!/bin/bash
set -euo pipefail

# Opens an issue announcing that the daily sync moved the anatomy census, in a
# pull request that merges itself without review.
#
# INPUTS:
# $1: run_url (required) - The URL of this workflow run.
# $2: run_id (required) - The id of this workflow run.
# $3: trigger (required) - What started the sync.
# Requires: GH_TOKEN with issues:write.

run_url="${1:?run_url argument is required}"
run_id="${2:?run_id argument is required}"
trigger="${3:?trigger argument is required}"

{
  echo "The daily pull sync regenerated \`anatomies/census.json\`, in a pull request that merges itself without review."
  echo
  echo "- Run: ${run_url}"
  echo "- Trigger: ${trigger}"
  echo
  echo "### What moved"
  echo '```'
  git show --stat --format= HEAD -- anatomies/census.json
  echo '```'
  echo
  echo "This is the ordinary case: the Coda document is the editing surface for anatomies, so an edit there moves the counts and the register categories. It is announced because nobody reviewed it — check that each new exception is one you would have accepted, and write its rationale."
} > /tmp/census-issue.md
gh issue create \
  --title "Anatomy census changed in the daily sync (run ${run_id})" \
  --body-file /tmp/census-issue.md
