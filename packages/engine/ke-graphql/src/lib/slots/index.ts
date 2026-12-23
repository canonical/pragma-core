/**
 * The slots domain: the `EntitySlots`, `EntityFact` and `EntityText` types
 * every `EntityMeta` answers with, the one choice of which fields a node shows
 * as facts, and search, which reads the same label and description.
 *
 * @module slots
 */

export { default as buildSearchField } from "./buildSearchField.js";
export { default as buildSlotsSchema } from "./buildSlotsSchema.js";
export type * from "./types.js";
