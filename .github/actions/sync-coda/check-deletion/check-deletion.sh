#!/bin/bash
set -euo pipefail

# Stages the regenerated data and runs the deletion guard on the staged diff,
# per the net-loss thresholds in src/scripts/evaluateDataDeletion.ts.
#
# Reads: SYNC_ALLOW_SHRINK, the escape hatch the guard script consumes.
# OUTPUTS:
# /tmp/deletion-guard.log: the guard's output, read by name-failing-guard.

git add data/ anatomies/census.json
bun src/scripts/checkDataDeletion.ts data/ 2>&1 | tee /tmp/deletion-guard.log
