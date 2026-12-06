#!/bin/bash
set -euo pipefail

# Installs the dependencies from bun.lock and fails if the install changed it.
#
# `--frozen-lockfile` is not used: Bun always rewrites the lockfile internally,
# so the flag fails even when bun.lock is unchanged
# (https://github.com/oven-sh/bun/issues/16692,
# https://github.com/oven-sh/bun/issues/19088). Comparing bun.lock after the
# install gives the same guarantee.
#
# `--ignore-scripts` keeps the `prepare` lifecycle script from building the
# whole monorepo during the install; the caller's build-command builds.
#
# The second install creates the workspace binary links the first one misses
# (https://github.com/oven-sh/bun/issues/19782).

bun install --ignore-scripts
git diff --exit-code bun.lock
bun install --ignore-scripts
