import type { GraphQLObjectType } from "graphql";
import type { EntityValue } from "../shared/index.js";

/** The predicates `label` and `description` read on one type, in order. */
export interface TextChains {
  readonly title: readonly string[];
  readonly description: readonly string[];
}

/**
 * What the slots read, for search: a node's label and description in a
 * language, exactly as `label` and `description` answer them, and the
 * chains each reads on a type, by its GraphQL name.
 */
export interface SlotReaders {
  label(parent: EntityValue, lang: string): string;
  description(parent: EntityValue, lang: string): string | null;
  textChains(typename: string): TextChains;
}

/** The slots type, and its readers for search. */
export interface SlotsSchema {
  slots: GraphQLObjectType;
  readers: SlotReaders;
}

/** A concrete class an instance may be served as, and how specific it is. */
export interface SearchType {
  readonly uri: string;
  /** How many ancestors the class has: the more, the more specific. */
  readonly depth: number;
}

/** Types whose instances read their label and description alike. */
export interface SearchGroup extends TextChains {
  readonly types: readonly SearchType[];
}
