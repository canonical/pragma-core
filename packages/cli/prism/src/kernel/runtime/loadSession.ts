/**
 * Resolve the boot decision into a live {@link StoreSession} — the heavy,
 * dynamic-import-only module that pulls ke/ke-graphql/oxigraph.
 *
 * The lazy store reaches this behind `await import(...)`, so nothing on the
 * storeless fast path (or in the `capabilities/index` static graph) loads the
 * runtime. Boot is cache-only and networkless: a cold store surfaces
 * STORE_UNAVAILABLE with the single `pragma sources update` recovery, rather
 * than silently reaching out.
 */

import type { ConfigLayers } from "../config/index.js";
import { materializeEmbeddedPack } from "./graphpack/embedded.js";
import { readPack } from "./graphpack/read.js";
import { type IgnoredPack, resolveSources } from "./resolveSources.js";
import { storeUnavailable } from "./storeReadiness.js";
import type { StoreSession } from "./types.js";

/** What {@link loadStoreSession} needs from the runtime. */
export interface LoadSessionContext {
  readonly cwd: string;
  readonly loadConfig: () => Promise<ConfigLayers>;
}

/**
 * Resolve the decision table to the directory of the pack to read, without
 * reading it: the built pack, or the snapshot materialized on disk.
 *
 * @param ctx - The working directory and memoized config loader.
 * @returns The pack directory, and the passed-over pack on the upgrade row.
 * @throws PragmaError STORE_UNAVAILABLE when the store is cold.
 * @note Impure — reads config, may materialize the embedded snapshot.
 */
export async function resolvePackDir(ctx: LoadSessionContext): Promise<{
  readonly dir: string;
  readonly ignoredPack?: IgnoredPack;
}> {
  const layers = await ctx.loadConfig();
  const decision = resolveSources(layers, ctx.cwd);

  if (decision.kind === "unavailable") {
    // The SAME cold-store diagnostic the native MCP surfaces raise (shared via
    // storeReadiness), so a cold store reads identically on every surface.
    throw storeUnavailable(decision.reason);
  }
  if (decision.kind === "pack") return { dir: decision.dir };
  const dir = await materializeEmbeddedPack();
  return decision.ignoredPack === undefined
    ? { dir }
    : { dir, ignoredPack: decision.ignoredPack };
}

/**
 * Boot the store session per the decision table.
 *
 * @param ctx - The working directory and memoized config loader.
 * @returns The booted store session.
 * @throws PragmaError STORE_UNAVAILABLE when the store is cold.
 * @note Impure — reads config, materializes/loads a pack, boots oxigraph.
 */
export async function loadStoreSession(
  ctx: LoadSessionContext,
): Promise<StoreSession> {
  const { dir, ignoredPack } = await resolvePackDir(ctx);
  const session = await readPack(dir);
  // Carry the passed-over pack (the upgrade row of the decision table) onto the
  // session, so a read can report which pack it did NOT answer from without
  // re-deriving the decision — the same reason the session already carries the
  // loaded pack's own manifest.
  return ignoredPack === undefined ? session : { ...session, ignoredPack };
}
