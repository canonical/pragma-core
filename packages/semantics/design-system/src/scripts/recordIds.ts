#!/usr/bin/env bun
/**
 * Records the ids `@canonical/ke` gives the copy of the package's graph and shapes
 * kept beside the record.
 *
 * Usage: bun src/scripts/recordIds.ts
 *
 * Reads `src/shapes/idsGraph.ttl` and `src/shapes/idsShapes.ttl`, and writes
 * `src/shapes/ids.txt`, the record the package test compares with what ke computes.
 * Nothing else writes that file. The copy does not follow `data/`, so a difference
 * is a change of every id stored for an unchanged graph: run this by hand, and only
 * when ke changes its ids on purpose.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEngine, readSources } from "@canonical/ke/node";
import readIds from "../shapes/readIds.js";

const folder = join(import.meta.dirname, "..", "shapes");
const record = await readIds(
  await loadEngine(),
  readSources({ patterns: ["idsGraph.ttl"], cwd: folder }),
  readSources({ patterns: ["idsShapes.ttl"], cwd: folder }),
);
writeFileSync(join(folder, "ids.txt"), record);

const ids = record
  .split("\n")
  .filter((line) => line !== "" && !line.startsWith("# "));
console.log(`Recorded ${ids.length} id(s) in src/shapes/ids.txt`);
