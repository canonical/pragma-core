#!/usr/bin/env bash
# Installs the Playwright browsers a browser test suite actually launches, and
# verifies the install produced exactly those executables.
#
# Two rules learnt from a main branch red for three days:
#
# 1. Never `bunx playwright`. Bun's isolated layout does not hoist playwright
#    to the root node_modules, so bunx falls back to fetching the latest
#    playwright from the registry and installs that version's browser builds,
#    which the workspace's pinned playwright-core then cannot find. The install
#    resolves through a package that declares playwright itself: Bun's layout
#    guarantees a declared dependency sits in that package's node_modules.
#
# 2. The decision is made here in shell, not in a step `if:`: composite-step
#    conditions mis-evaluated silently, skipping the install with nothing in
#    the log. This script always runs, always logs the input it received, exits
#    0 when not requested, and fails at the cause, naming the missing revision.
#
# INPUTS (environment, set by the sibling action.yml):
# INSTALL_PLAYWRIGHT (required) - 'true' installs; anything else skips; empty errors.
# PLAYWRIGHT_PACKAGE (required) - The package directory whose playwright is used.
# PLAYWRIGHT_BROWSERS (required) - The browsers, separated by spaces.
set -euo pipefail

echo "install-browsers install input = '${INSTALL_PLAYWRIGHT:-}'"
if [ -z "${INSTALL_PLAYWRIGHT:-}" ]; then
  echo "::error::install-browsers' install input arrived empty: it is required, so empty means input propagation into the composite failed"
  exit 1
fi
if [ "${INSTALL_PLAYWRIGHT}" != "true" ]; then
  echo "browser install not requested; skipping"
  exit 0
fi

package="${PLAYWRIGHT_PACKAGE:?the package input is required}"
read -r -a browsers <<< "${PLAYWRIGHT_BROWSERS:?the browsers input is required}"

PW_CLI="${package}/node_modules/playwright/cli.js"
if [ ! -f "$PW_CLI" ]; then
  echo "::error::playwright not found at ${PW_CLI} (the package's own resolution); cannot install browsers deterministically"
  exit 1
fi
echo "suite playwright: $(bun "$PW_CLI" --version)"
bun "$PW_CLI" install --with-deps "${browsers[@]}"
echo "ms-playwright contents after install:"
ls ~/.cache/ms-playwright/ || true

# Verify the exact revisions the package's playwright-core resolves. Chromium
# also launches its headless shell. browsers.json is found through the
# playwright package (Bun keeps a package's dependencies beside it), never
# through a root hoist.
names=("${browsers[@]}")
for browser in "${browsers[@]}"; do
  if [ "$browser" = "chromium" ]; then
    names+=("chromium-headless-shell")
  fi
done
BROWSERS_JSON="$(dirname "$(realpath "$PW_CLI")")/../playwright-core/browsers.json"
EXPECTED=$(jq -r --arg names "${names[*]}" '($names | split(" ")) as $wanted | .browsers[] | select(.name as $n | $wanted | index($n)) | (.name | gsub("-";"_")) + "-" + .revision' "$BROWSERS_JSON")
missing=0
for dir in $EXPECTED; do
  [ -d "$HOME/.cache/ms-playwright/$dir" ] || { echo "::error::expected ${dir} in ms-playwright (the package's playwright-core revision)"; missing=1; }
done
exit "$missing"
