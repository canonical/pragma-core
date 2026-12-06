/**
 * The gate a schema that promises required fields non-null puts in front
 * of its store: why a store cannot be served now, the one error a refused
 * operation answers with, and the checks every execution of such a schema
 * runs, whatever executes it.
 *
 * @module gate
 */

export {
  bindSchema,
  isPromotedField,
  isValidatedStoreSchema,
  refusalError,
  refusalFor,
  STORE_NOT_CONFORMING,
  selectsOnlyTheReport,
} from "./refusalFor.js";
export {
  default as storeRefusal,
  readMarker,
  type ServedClasses,
  type StoreRefusal,
  type ValidatedStoreMarker,
} from "./storeRefusal.js";
