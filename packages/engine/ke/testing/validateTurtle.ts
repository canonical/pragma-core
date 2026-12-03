import createStore from "../src/lib/createStore.js";
import type { ValidateOptions, ValidationReport } from "../src/lib/types.js";
import { SHACL_PREFIXES } from "./fixtures.js";

/**
 * Validate a Turtle graph that holds both data and shapes, as one store.
 * The usual prefixes (`ex:`, `sh:`, `rdf:`, `rdfs:`, `xsd:`) are declared.
 *
 * @note Impure — creates and disposes an Oxigraph store.
 *
 * @example
 * ```ts
 * const report = await validateTurtle(`ex:s sh:targetNode ex:a ; sh:class ex:C .`);
 * report.conforms; // false
 * ```
 */
export default async function validateTurtle(
  ttl: string,
  options: ValidateOptions = {},
): Promise<ValidationReport> {
  const store = await createStore({
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  try {
    return await store.validate(options);
  } finally {
    store.dispose();
  }
}
