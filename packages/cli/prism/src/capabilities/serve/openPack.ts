/**
 * Open a built pack for serving, inside a worker thread.
 *
 * A worker thread starts with fresh modules and no installed distribution,
 * so it opens the pack with the engine alone: the store from the pack's
 * n-quads dump and the schema from its extraction, the way every read boots
 * one. Unlike a read, the store validates itself against the shapes it holds
 * and keeps the run (`validation: "report"`), so the schema's report fields
 * (`Query.validation`, `EntityMeta.violations`) answer from it rather than
 * answering null.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import {
  type CompilerContext,
  compileFromExtraction,
} from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import { readManifest } from "../../kernel/runtime/graphpack/manifest.js";
import {
  DATA_FILE,
  SCHEMA_FILE,
} from "../../kernel/runtime/graphpack/types.js";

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
 * @throws Error when the pack has no manifest.
 * @note Impure — loads the store and validates it.
 */
export async function openPack(dir: string): Promise<OpenedPack> {
  const manifest = readManifest(dir);
  if (manifest === undefined) {
    throw new Error(`The pack at ${dir} is incomplete.`);
  }
  const store = await createStore({
    sources: [],
    prefixes: manifest.prefixes,
    cache: join(dir, DATA_FILE),
    validation: "report",
  });
  const compiled = compileFromExtraction(
    readFileSync(join(dir, SCHEMA_FILE), "utf-8"),
    { loaderCache: "process" },
  );
  return {
    store,
    schema: compiled.schema,
    context: () => compiled.createContext(store),
  };
}
