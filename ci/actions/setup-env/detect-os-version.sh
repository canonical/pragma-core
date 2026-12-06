#!/usr/bin/env bash
# Prints the runner's OS release (VERSION_ID of /etc/os-release) as the step
# output `version`, which every cache key of setup-env carries.
#
# OUTPUTS:
# version: the release, such as 24.04.
set -euo pipefail

# shellcheck source=/dev/null
version="$(. /etc/os-release && echo "$VERSION_ID")"
echo "version=$version" >> "$GITHUB_OUTPUT"
