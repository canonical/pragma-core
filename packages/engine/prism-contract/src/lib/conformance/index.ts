/**
 * The conformance tools: the corpus every provider must answer identically,
 * and the checks a provider's own tests run against it.
 *
 * @module conformance
 */

export { checkContractFields } from "./checkContractFields.js";
export { checkCorpusSlots } from "./checkCorpusSlots.js";
export { CONFORMANCE_CORPUS } from "./corpus.js";
export type * from "./types.js";
