import type { Engine } from "../lib/types.js";

/**
 * Load the engine `createStore()` runs on, from Oxigraph's build for Node.
 * The build is loaded by the first call, not when this module is imported.
 * Every call gives the same engine.
 *
 * @returns The engine, for `createStore({ engine })`.
 * @note Impure — loads a WebAssembly module.
 *
 * @example
 * ```ts
 * import { createStore } from "@canonical/ke";
 * import { loadEngine } from "@canonical/ke/node";
 *
 * const store = await createStore({
 *   engine: await loadEngine(),
 *   sources: [{ content: "<urn:a> <urn:b> <urn:c> ." }],
 * });
 * ```
 */
export default async function loadEngine(): Promise<Engine> {
  return (await import("oxigraph")) as unknown as Engine;
}
