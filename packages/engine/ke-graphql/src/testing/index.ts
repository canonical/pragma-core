/**
 * Internal test-support surface: the shared fixtures the compiler,
 * pipeline, execution, and handler tests compile against, plus the narrowing
 * assertions those tests use to read through optional values. Reachable
 * through the `#testing` subpath alias. Excluded from the build — nothing in
 * dist imports it, and it is never published.
 *
 * @module testing
 */

export { assertData, assertPresent } from "./assertPresent.js";
export { default as bootStore } from "./bootStore.js";
export { default as catchRejection } from "./catchRejection.js";
export { default as collectAll } from "./collectAll.js";
export { default as countLoads } from "./countLoads.js";
export { default as craftIncrementalResults } from "./craftIncrementalResults.js";
export {
  ANNOTATED_BASE_TTL,
  ANNOTATED_TTL,
  BLANK_NODES_TTL,
  DEFERRED_CASES,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_NOT_CONFORMING_TTL,
  DOCUMENTS_QUERY,
  DOCUMENTS_TTL,
  DOMAINLESS_TTL,
  DS_REALISTIC_TTL,
  EDGE_CASES_TTL,
  INHERITANCE_TTL,
  INVERSE_TTL,
  MINIMAL_TTL,
  PREFIXES,
  SHACL_TTL,
  SLOTS_TTL,
} from "./fixtures.js";
export { default as nodesOf } from "./nodesOf.js";
