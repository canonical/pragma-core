#!/bin/bash
set -euo pipefail

# Commits the regenerated data, census and ids on a new branch, opens a pull request for it and
# sets it to merge itself (squash) once the required checks pass. Main requires
# a pull request, and the pull request checks test the sync before it lands.
#
# INPUTS:
# $1: title (required) - The commit message and pull request title.
# $2: run_url (required) - The URL of this workflow run.
# Requires: GH_TOKEN that can push and open pull requests.
# Reads: /tmp/sync-report.md, when the report step wrote one.

title="${1:?title argument is required}"
run_url="${2:?run_url argument is required}"

git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"
git add data/ anatomies/census.json src/shapes/ids.txt
if git diff --cached --quiet; then
  echo "No changes to commit"
  exit 0
fi

branch="chore/sync-coda-$(date -u +%Y%m%d-%H%M%S)"
git switch -c "$branch"
git commit -m "$title"
git push origin "$branch"
{
  echo "Regenerated \`packages/semantics/design-system/data/\` and \`anatomies/census.json\` from Coda, and recorded the ids of the new graph in \`src/shapes/ids.txt\`. This pull request merges itself when the required checks are green. Run: $run_url"
  echo
  if [ -s /tmp/sync-report.md ]; then cat /tmp/sync-report.md; else echo "The fail-closed guards passed and nothing was left out."; fi
} > /tmp/sync-pr-body.md
gh pr create --base main --head "$branch" --title "$title" --body-file /tmp/sync-pr-body.md
gh pr merge "$branch" --auto --squash
