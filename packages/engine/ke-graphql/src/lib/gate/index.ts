/**
 * The gate a schema puts in front of a store that enforces its shapes:
 * why such a store cannot be served now, the one error a refused
 * operation answers with, and the checks every execution of the schema
 * runs, whatever executes it.
 *
 * @module gate
 */

export {
  GATED_FIELDS,
  type GateMarker,
  readsStoreData,
  refusalError,
  refusalFor,
  STORE_NOT_CONFORMING,
  UNGATED_ROOTS,
} from "./refusalFor.js";
export { default as storeRefusal, type StoreRefusal } from "./storeRefusal.js";
