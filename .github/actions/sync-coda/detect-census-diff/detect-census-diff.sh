#!/bin/bash
set -euo pipefail

# Reports whether the regenerated anatomy census differs from the committed
# one. Runs before anything is staged: once `git add` has run, only
# `git diff --cached` sees the change. A diff is a success path, not a failure.
#
# OUTPUTS:
# $GITHUB_OUTPUT: diff=true when anatomies/census.json changed.

if ! git diff --quiet -- anatomies/census.json; then
  echo "diff=true" >> "$GITHUB_OUTPUT"
fi
