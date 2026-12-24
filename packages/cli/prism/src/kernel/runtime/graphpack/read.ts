/**
 * Boot a {@link StoreSession} from a built pack directory — the perf keystone.
 *
 * The store is made from the `data.nq` dump (no TTL parse), and
 * the executable GraphQL schema is rebuilt from `schema.json` via ke-graphql's
 * `compileFromExtraction` — passes 2-7, pure JS, no store, no SPARQL. The live
 * 7-pass `compile` is NEVER called here; that only runs at build time. The
 * entity index is a plain `JSON.parse`. The result is an immutable session the
 * lazy store memoizes for the process's lifetime.
 *
 * Reached only behind a dynamic import (store boot), never on the storeless
 * fast path.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compileFromExtraction } from "@canonical/ke-graphql";
import { BIN_NAME } from "../../../constants.js";
import { callRecovery, PragmaError } from "../../error/index.js";
import { BUILD_STORE_CALL } from "../../spec/call.js";
import type { StoreSession } from "../types.js";
import discardPackData from "./discardPackData.js";
import loadPackStore from "./loadPackStore.js";
import { readManifest } from "./manifest.js";
import { packIndexSchema } from "./schemas.js";
import {
  INDEX_FILE,
  PACK_INDEX_VERSION,
  type PackIndex,
  SCHEMA_FILE,
} from "./types.js";

/** STORE_UNAVAILABLE with the canonical `pragma sources update` recovery (CLI + MCP). */
function packUnavailable(reason: string): PragmaError {
  return PragmaError.storeUnavailable(reason, {
    recovery: callRecovery(
      BUILD_STORE_CALL,
      "Rebuild the local store from the configured packs.",
    ),
  });
}

/**
 * STORE_UNAVAILABLE for an index whose format is newer than this CLI reads,
 * recovered by upgrading the CLI rather than rebuilding the pack.
 */
function packFromNewerCli(dir: string, version: number): PragmaError {
  return PragmaError.storeUnavailable(
    `The pack at ${dir} was written by a newer ${BIN_NAME} (index format ${version}; this version reads up to ${PACK_INDEX_VERSION}).`,
    {
      recovery: callRecovery(
        { verb: "upgrade" },
        `Upgrade ${BIN_NAME} to read this pack, or remove ${dir} so it rebuilds.`,
      ),
    },
  );
}

/**
 * Read and validate a pack's `index.json`.
 *
 * The format is checked before the shape, so a pack from a newer CLI is named
 * as such instead of failing validation; any other unreadable index is
 * STORE_UNAVAILABLE with the rebuild recovery, never a raw validation error.
 *
 * @param dir - The pack directory.
 * @returns The validated index.
 * @throws PragmaError STORE_UNAVAILABLE when the index is newer or unreadable.
 * @note Impure — reads from disk.
 */
function readIndex(dir: string): PackIndex {
  const unreadable = `The pack at ${dir} has an unreadable index.`;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(join(dir, INDEX_FILE), "utf-8"));
  } catch {
    throw packUnavailable(unreadable);
  }
  const version =
    typeof raw === "object" && raw !== null
      ? (raw as { version?: unknown }).version
      : undefined;
  if (typeof version === "number" && version > PACK_INDEX_VERSION) {
    throw packFromNewerCli(dir, version);
  }
  const parsed = packIndexSchema.safeParse(raw);
  if (!parsed.success) throw packUnavailable(unreadable);
  return parsed.data;
}

/**
 * Read a pack directory into a bootable store session.
 *
 * @param dir - The pack directory (must hold a complete pack).
 * @returns The store session: store, schema, context factory, prefixes, index,
 *   and the pack's own manifest (its provenance, carried rather than re-read).
 * @throws PragmaError STORE_UNAVAILABLE when the pack is incomplete, its
 *   index is unreadable or written by a newer CLI, or its dump is missing,
 *   is not n-quads or is truncated.
 * @throws Error when the dump is not at fault and the store still cannot be
 *   made (see `loadPackStore`).
 * @note Impure — creates a store from the pack's n-quads dump, and removes a
 *   dump it refuses so the next build replaces the pack.
 */
export async function readPack(dir: string): Promise<StoreSession> {
  const manifest = readManifest(dir);
  if (!manifest) {
    throw packUnavailable(`The pack at ${dir} is incomplete.`);
  }
  // Read before the store boots, so a refused index leaves nothing to dispose.
  const index = readIndex(dir);

  const loaded = await loadPackStore(dir, manifest);
  if ("refused" in loaded) throw packUnavailable(loaded.refused);
  const { store } = loaded;

  // `loaderCache: "process"` shares the DataLoader caches across every context
  // for this store's lifetime (the MCP p95 win) — sound because a store does
  // not change once it is made.
  const compiled = compileFromExtraction(
    readFileSync(join(dir, SCHEMA_FILE), "utf-8"),
    { loaderCache: "process" },
  );

  // A pack built before the manifest recorded its triple count has no
  // count for `loadPackStore` to hold the store to. An empty store beside a
  // populated index is still not that pack's graph.
  if (
    manifest.tripleCount === undefined &&
    index.entities.length > 0 &&
    store.size === 0
  ) {
    discardPackData(dir);
    throw packUnavailable(`The pack at ${dir} has a corrupt data cache.`);
  }

  return {
    store,
    schema: compiled.schema,
    createContext: compiled.createContext,
    prefixes: manifest.prefixes,
    index,
    manifest,
  };
}
