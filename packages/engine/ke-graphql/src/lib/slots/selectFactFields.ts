// =============================================================================
// Slots: the eight questions every node answers the same way — label,
// category, description, facts, location, parent, status, version — so a
// consumer can show any kind of thing without knowing its type.
//
// Each slot reads a FIXED predicate chain decided once per GraphQL type, at
// build time, exactly like the descriptive fields: the class's annotated
// source (graphql:locationFrom / parentFrom / statusFrom / versionFrom,
// nearest ancestor wins) heads the chain, and a standard-vocabulary default
// follows it, so a graph with no rules still answers what it honestly can.
//
// Facts have no rule of their own yet. Which properties a node shows, and in
// what order, is chosen by `selectFactFields`, the one place a future reader
// of SHACL presentation hints (sh:order, sh:name, sh:group) plugs in. The
// schema does not change when it does.
// =============================================================================

import type { Lexical } from "../resolver/index.js";
import type { MappedField, TripleValue } from "../shared/index.js";

/** A single-valued scalar field a node may show as a fact. */
export interface FactField {
  /** The property the field reads. */
  readonly predicate: string;
  /** The field's GraphQL name on this type: the fact's name. */
  readonly name: string;
}

/**
 * Code-unit order, so the result does not depend on the runtime's locale.
 * Field names are unique within a type, so two names never compare equal.
 */
const compareNames = (a: FactField, b: FactField): number =>
  a.name < b.name ? -1 : 1;

/**
 * The fact candidates of one type, in the order a node shows them: every
 * single-valued scalar field, by field name.
 *
 * This is the seam for presentation hints. When the shapes of a class carry
 * `sh:order`, the order is read here and nowhere else; the slot, its
 * arguments and its result type stay as they are. Pure.
 */
export const selectFactFields = (fields: Iterable<MappedField>): FactField[] =>
  [...fields]
    .filter((field) => !field.list && field.type.kind === "scalar")
    .map((field) => ({ predicate: field.propertyUri, name: field.graphqlName }))
    .sort(compareNames);

/** The literals among a slot's values, as descriptive candidates. Pure. */
export const toLexicals = (values: readonly TripleValue[]): Lexical[] =>
  values.flatMap((value) =>
    value.kind === "literal"
      ? [{ value: value.value, lang: value.language ?? "" }]
      : [],
  );
