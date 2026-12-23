/**
 * `@canonical/prism-contract/testing`: the conformance tools a provider's
 * own tests run — the corpus every provider must answer identically, and the
 * checks against it (its slots, its searches and its lists) and against every
 * contract field.
 *
 * @module testing
 */

export { default as checkContractFields } from "./checkContractFields.js";
export { default as checkCorpusLists } from "./checkCorpusLists.js";
export { default as checkCorpusSearch } from "./checkCorpusSearch.js";
export { default as checkCorpusSlots } from "./checkCorpusSlots.js";
export { CONFORMANCE_CORPUS } from "./corpus.js";
export type * from "./types.js";
