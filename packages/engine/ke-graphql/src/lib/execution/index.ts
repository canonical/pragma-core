/**
 * The execution domain: in-process query execution with incremental
 * delivery, the translation into Relay's legacy payloads, build-time static
 * extraction, and the persisted-query manifest builder.
 *
 * @module execution
 */

export { adaptToRelayPayloads } from "./adaptToRelayPayloads.js";
export type {
  ExtractStaticOptions,
  StaticQuery,
} from "./extractStatic.js";
export { default as extractStatic } from "./extractStatic.js";
export {
  type ExecuteLocalArgs,
  executeLocal,
  isIncrementalResults,
  mapIncrementalResults,
  mergeIncremental,
} from "./incremental.js";
export { createPersistedManifest, sha256Hex } from "./persisted.js";
export type * from "./types.js";
