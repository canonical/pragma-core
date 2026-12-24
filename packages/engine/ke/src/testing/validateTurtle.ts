import createStore from "../lib/createStore.js";
import type { ValidateOptions, ValidationReport } from "../lib/types.js";
import loadEngine from "../node/loadEngine.js";
import { SHACL_PREFIXES } from "./fixtures.js";

/**
 * Validate a Turtle graph that holds both data and shapes, as one store.
 * The usual prefixes (`ex:`, `sh:`, `rdf:`, `rdfs:`, `xsd:`) are declared.
 *
 * @note Impure — creates an Oxigraph store, and releases it.
 *
 * @example
 * ```ts
 * import { validateTurtle } from "@canonical/ke/testing";
 *
 * const report = await validateTurtle(`ex:s sh:targetNode ex:a ; sh:class ex:C .`);
 * report.conforms; // false
 * ```
 */
export default async function validateTurtle(
  ttl: string,
  options: ValidateOptions = {},
): Promise<ValidationReport> {
  using store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  // Awaited here: the store is released when this block ends.
  return await store.validate(options);
}
