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
 * The fact candidates of one type, in the order a node shows them: its
 * single-valued scalar fields, in `order` — the class's fields as
 * `orderClassFields` orders them (by SHACL group and `sh:order`, then local
 * name), the order `_meta.fields` gives. A property in `order` with no such
 * field on the type is skipped. Pure.
 */
export const selectFactFields = (
  order: readonly string[],
  fields: Iterable<MappedField>,
): FactField[] => {
  const byProperty = new Map(
    [...fields]
      .filter((field) => !field.list && field.type.kind === "scalar")
      .map((field) => [field.propertyUri, field.graphqlName]),
  );
  return order.flatMap((predicate) => {
    const name = byProperty.get(predicate);
    return name === undefined ? [] : [{ predicate, name }];
  });
};

/** The literals among a slot's values, as descriptive candidates. Pure. */
export const toLexicals = (values: readonly TripleValue[]): Lexical[] =>
  values.flatMap((value) =>
    value.kind === "literal"
      ? [{ value: value.value, lang: value.language ?? "" }]
      : [],
  );
