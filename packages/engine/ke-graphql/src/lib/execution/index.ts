/**
 * The execution domain: in-process query execution with incremental
 * delivery, the Relay legacy-format adapter, build-time static
 * extraction, and the persisted-query manifest builder.
 *
 * @module execution
 */

export type {
  ExtractStaticOptions,
  StaticQuery,
} from "./extractStatic.js";
export { default as extractStatic } from "./extractStatic.js";
export {
  type ExecuteLocalArgs,
  executeLocal,
  isIncrementalResults,
  mergeIncremental,
  relayFormatAdapter,
} from "./incremental.js";
export { createPersistedManifest, sha256Hex } from "./persisted.js";
export { STORE_NOT_CONFORMING } from "./refusalFor.js";
export {
  default as storeRefusal,
  type StoreRefusal,
} from "./storeRefusal.js";
export type * from "./types.js";
