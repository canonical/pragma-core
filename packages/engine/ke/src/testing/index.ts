/**
 * `@canonical/ke/testing`: helpers for testing code that uses a ke store.
 *
 * @experimental A testing contract kept apart from the main barrel; it may
 * change between minor versions.
 * @module
 */
export { default as createTestStore } from "./createTestStore.js";
export {
  COMPONENTS_TTL,
  EMPTY_TTL,
  MINIMAL_TTL,
  MULTI_TYPE_TTL,
  ONTOLOGY_TTL,
  ORGANIZATIONS_TTL,
  PEOPLE_TTL,
  SHACL_PREFIXES,
  STANDARDS_TTL,
} from "./fixtures.js";
export { expectAsk, expectConstruct, expectSelect } from "./narrow.js";
export { registerMatchers } from "./registerMatchers.js";
export type {
  GraphSource,
  TestStoreOptions,
  TestStoreResult,
} from "./types.js";
export { default as validateTurtle } from "./validateTurtle.js";
