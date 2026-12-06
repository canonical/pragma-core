/**
 * `@canonical/prism-contract/testing`: the conformance tools a provider's
 * own tests run — the corpus every provider must answer identically, and the
 * checks against it and against every contract field.
 *
 * @module testing
 */

export { checkContractFields } from "./checkContractFields.js";
export { checkCorpusSlots } from "./checkCorpusSlots.js";
export { CONFORMANCE_CORPUS } from "./corpus.js";
export type * from "./types.js";
