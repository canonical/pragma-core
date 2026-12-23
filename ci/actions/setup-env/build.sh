#!/bin/bash
set -euo pipefail

# Runs the caller's build command from the repository root.
#
# INPUTS:
# BUILD_COMMAND (required) - The command, run in bash with errexit and pipefail, as a workflow `run:` step is.

build_command="${BUILD_COMMAND:?BUILD_COMMAND is required}"

echo "$build_command"
bash -eo pipefail -c "$build_command"
