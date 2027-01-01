/**
 * @canonical/ke — Headless triple store runtime
 *
 * @example
 * ```ts
 * import { createStore, sparql } from "@canonical/ke";
 * import { loadEngine } from "@canonical/ke/node";
 *
 * const store = await createStore({
 *   engine: await loadEngine(),
 *   sources: [{ content: '<urn:alice> <http://schema.org/name> "Alice" .' }],
 *   prefixes: { schema: "http://schema.org/" },
 * });
 *
 * const result = await store.query(sparql`SELECT ?name WHERE { ?s schema:name ?name }`);
 * ```
 */

export * from "./lib/index.js";
