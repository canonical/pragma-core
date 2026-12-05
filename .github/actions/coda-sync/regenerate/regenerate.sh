#!/bin/bash
set -euo pipefail

# Runs the Coda sync from the design-system package folder. The transform
# aborts, leaving data/ untouched, on a table missing from the extract, a table
# that yields zero subjects, an upstream row whose uri is present but malformed,
# or a large shrink against the committed dataset.
#
# Requires: CODA_API_KEY in the environment.
# OUTPUTS:
# /tmp/sync-build.log: the sync's output, read by the report steps.

bun run sync:coda 2>&1 | tee /tmp/sync-build.log
