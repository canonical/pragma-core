/**
 * Open a built pack for serving, inside a worker thread.
 *
 * A worker thread starts with fresh modules and no installed distribution,
 * so it opens the pack with the engine alone: the store from the pack's
 * n-quads dump and the schema from its extraction, the way every read boots
 * one. The store does not validate itself, so a worker opens in well under a
 * second whatever shapes the pack holds, and a replaced worker repeats no
 * validation; the schema is compiled without the report types
 * (`validationReport: false`, in place of what the pack states) rather than
 * serving them always empty. The validation report is `check`'s to give.
 */

import type { Store } from "@canonical/ke";
import type { CompilerContext } from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import loadPackSchema from "../../kernel/runtime/graphpack/loadPackSchema.js";
import loadPackStore from "../../kernel/runtime/graphpack/loadPackStore.js";
import { readManifest } from "../../kernel/runtime/graphpack/manifest.js";

/** An opened pack: its store, its schema and a context per request. */
export interface OpenedPack {
  readonly store: Store;
  readonly schema: GraphQLSchema;
  readonly context: () => CompilerContext;
}

/**
 * Open the pack in `dir`.
 *
 * @param dir - A complete pack directory.
 * @returns The opened pack.
 * @throws Error when the pack has no manifest, its dump is missing, is not
 *   n-quads the store can load or is truncated, the engine cannot make any
 *   store (see `loadPackStore`), or its schema is of another extraction
 *   format than the engine reads or does not compile (see `loadPackSchema`).
 * @note Impure — loads the store from the pack's dump, and removes a dump it
 *   refuses so the next build replaces the pack.
 */
export async function openPack(dir: string): Promise<OpenedPack> {
  const manifest = readManifest(dir);
  if (manifest === undefined) {
    throw new Error(`The pack at ${dir} is incomplete.`);
  }
  const loaded = await loadPackStore(dir, manifest);
  if ("refused" in loaded) throw new Error(loaded.refused);
  const { store } = loaded;
  const schema = loadPackSchema(dir, { validationReport: false });
  if ("refused" in schema) throw new Error(schema.refused);
  const { compiled } = schema;
  return {
    store,
    schema: compiled.schema,
    context: () => compiled.createContext(store),
  };
}
