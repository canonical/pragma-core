/**
 * The hardening domain: the package's production-safety posture in one named
 * place — the IRI-injection guard and the string-literal serializer for
 * SPARQL interpolation, the absolute-IRI admission gate for `node(id:)`,
 * connection page-size clamping, the query-depth and search-count validation
 * rules, the bounded loader cache, and production error masking. Defaults
 * live in ./constants; the HTTP layer, the connection helpers, and the
 * context factory consume these so the policy is discoverable and tunable,
 * never a magic number lurking in a resolver.
 *
 * @module hardening
 */

export { default as clampConnectionArgs } from "./clampConnectionArgs.js";
export {
  DEFAULT_MAX_QUERY_DEPTH,
  DEFAULT_MAX_SEARCHES,
  DEFAULT_PAGE_SIZE,
  DEFAULT_PROCESS_CACHE_SIZE,
  MAX_PAGE_SIZE,
} from "./constants.js";
export { default as createBoundedCache } from "./createBoundedCache.js";
export { default as createDepthLimitRule } from "./createDepthLimitRule.js";
export { default as createSearchLimitRule } from "./createSearchLimitRule.js";
export { default as isAbsoluteIri } from "./isAbsoluteIri.js";
export { default as isSafeIri } from "./isSafeIri.js";
export { default as maskError } from "./maskError.js";
export { default as serializeSparqlString } from "./serializeSparqlString.js";
