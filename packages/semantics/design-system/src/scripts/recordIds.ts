#!/usr/bin/env bun
/**
 * Records the ids `@canonical/ke` gives the committed graph.
 *
 * Usage: bun src/scripts/recordIds.ts
 *
 * Writes `src/shapes/ids.txt`, the record the package test compares with what ke
 * computes. Nothing else writes that file. Run it when the graph or the shapes
 * change; when only the code that computes the ids changed, a difference is a
 * change of every stored id and not a reason to record again.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { packageShapes, packageSources } from "../shapes/checkShapes.js";
import readIds from "../shapes/readIds.js";

const root = join(import.meta.dirname, "..", "..");
const file = join(root, "src", "shapes", "ids.txt");
const record = await readIds(packageSources(root), packageShapes(root));
writeFileSync(file, record);

const count = (section: string) =>
  record.split(`# ${section}\n`)[1].split("# ")[0].split("\n").length - 1;
console.log(
  `Recorded ${count("shapes")} shape id(s), ${count("groups")} group id(s) and ` +
    `${count("results")} result id(s) in src/shapes/ids.txt`,
);
