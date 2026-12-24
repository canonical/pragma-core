import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import createStore from "../lib/createStore.js";
import type { Source } from "../lib/types.js";
import { loadEngine, readSources } from "../node/index.js";
import { PEOPLE_TTL } from "./fixtures.js";
import type { TestStoreOptions, TestStoreResult } from "./types.js";

/**
 * Create a test store from TTL string(s), optionally with named graphs.
 *
 * Writes TTL to temp files and creates a store from them.
 * Call cleanup() when done: it releases the store and removes the temp
 * files, so nothing reads the store after it.
 *
 * @note Impure — writes temp files, creates Oxigraph store, reads TTL.
 *
 * @example
 * ```ts
 * import {
 *   COMPONENTS_TTL,
 *   createTestStore,
 *   ONTOLOGY_TTL,
 *   STANDARDS_TTL,
 * } from "@canonical/ke/testing";
 *
 * // Simple — default graph only
 * const simple = await createTestStore({ ttl: ONTOLOGY_TTL });
 *
 * // Named graphs — ontology in default, data in named graph
 * const { store, cleanup } = await createTestStore({
 *   ttl: ONTOLOGY_TTL,
 *   graphs: [
 *     { ttl: COMPONENTS_TTL, graph: "urn:test:components" },
 *     { ttl: STANDARDS_TTL, graph: "urn:test:standards" },
 *   ],
 * });
 * ```
 */
export default async function createTestStore(
  options: TestStoreOptions = {},
): Promise<TestStoreResult> {
  const tmpDir = join(
    tmpdir(),
    `ke-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  mkdirSync(tmpDir, { recursive: true });

  const sources: Source[] = [];
  let fileIndex = 0;

  // Write default graph TTL files (no graph assignment)
  const ttlContent = options.ttl ?? PEOPLE_TTL;
  const ttlArray = Array.isArray(ttlContent) ? ttlContent : [ttlContent];

  for (const ttl of ttlArray) {
    const fileName = `test-${fileIndex}.ttl`;
    writeFileSync(join(tmpDir, fileName), ttl, "utf-8");
    sources.push(...readSources({ patterns: [fileName], cwd: tmpDir }));
    fileIndex++;
  }

  // Write named graph TTL files (each assigned to its graph URI)
  if (options.graphs) {
    for (const graphSource of options.graphs) {
      const fileName = `test-${fileIndex}.ttl`;
      writeFileSync(join(tmpDir, fileName), graphSource.ttl, "utf-8");
      sources.push(
        ...readSources({
          patterns: [fileName],
          cwd: tmpDir,
          graph: graphSource.graph,
        }),
      );
      fileIndex++;
    }
  }

  const store = await createStore({
    engine: await loadEngine(),
    sources,
    prefixes: options.prefixes,
  });

  const cleanup = () => {
    // The files go whether or not the store could be released.
    try {
      store[Symbol.dispose]();
    } finally {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors in tests
      }
    }
  };

  return { store, tmpDir, cleanup };
}
