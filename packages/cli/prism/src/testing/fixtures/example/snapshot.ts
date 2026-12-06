/**
 * The example distribution's graph snapshot: the recipe graph, built once per
 * run by `snapshot.globalSetup.ts` into the directory the environment names,
 * and read back here as the distribution's `embedded` snapshot. Built rather
 * than committed, so it can never drift from the program that reads it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EmbeddedSnapshot } from "../../../kernel/distribution/types.js";

/** The environment variable naming the built snapshot's directory. */
export const SNAPSHOT_DIR_ENV = "PRISM_TEST_SNAPSHOT_DIR";

/**
 * The snapshot built for this run, or `undefined` outside a test run.
 *
 * @returns The snapshot, its small artifacts read now and its large ones on
 *   demand.
 * @note Impure — reads the built snapshot's files.
 */
export function exampleSnapshot(): EmbeddedSnapshot | undefined {
  const dir = process.env[SNAPSHOT_DIR_ENV];
  if (dir === undefined) return undefined;
  const read = (file: string): string => readFileSync(join(dir, file), "utf-8");
  return {
    manifest: read("manifest.json"),
    stories: read("stories.json"),
    index: async () => read("index.json"),
    data: async () => ({
      dataNq: read("data.nq"),
      schemaJson: read("schema.json"),
    }),
  };
}
