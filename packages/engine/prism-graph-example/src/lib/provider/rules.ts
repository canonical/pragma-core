/**
 * Slots by hand: which predicate answers each descriptive field and each
 * slot of a class, read from the rules the dataset states, and what a node
 * says for a predicate.
 *
 * The rules are data on the classes (`ExampleClass.rules`), inherited down the
 * tree with the nearest class winning, and each heads a chain whose tail is
 * the standard-vocabulary default. Nothing here knows a metro term: a class
 * added to the dataset gets every slot from these functions unchanged.
 */

import {
  DCTERMS_DESCRIPTION,
  DCTERMS_IS_PART_OF,
  OWL_VERSION_INFO,
  RDFS_COMMENT,
  RDFS_LABEL,
  SKOS_BROADER,
  SKOS_DEFINITION,
  SKOS_PREF_LABEL,
} from "./constants.js";
import { localName } from "./descriptive.js";
import type {
  ExampleClass,
  ExampleEntity,
  ExampleProperty,
  ExampleRef,
  ExampleRuleName,
  ExampleText,
  ExampleValue,
  LangMap,
} from "./types.js";

/** The predicate chain each descriptive field and each pointer slot reads. */
export interface Chains {
  readonly title: readonly string[];
  readonly label: readonly string[];
  readonly comment: readonly string[];
  readonly definition: readonly string[];
  /** The comment chain, then the definition chain, then dcterms:description. */
  readonly description: readonly string[];
  readonly location: readonly string[];
  readonly parent: readonly string[];
  readonly status: readonly string[];
  readonly version: readonly string[];
}

/** What a node asserts: its descriptive literals and its other values. */
export type Described = Pick<
  ExampleEntity,
  "labels" | "comments" | "definitions" | "values"
>;

/** A literal value: a plain string or number (untagged), or a tagged text. */
export const isLiteral = (
  value: ExampleValue,
): value is string | number | ExampleText =>
  typeof value === "string" ||
  typeof value === "number" ||
  (typeof value === "object" && "text" in value);

/** A reference to another entity. */
export const isRef = (value: ExampleValue): value is ExampleRef =>
  typeof value === "object" && "ref" in value;

/**
 * The rule a class states for `name`: its own, else the nearest ancestor's.
 * `lineage` is the class followed by its ancestors, nearest first and, at one
 * distance, by IRI, so the first that states the rule is the one that wins.
 */
export const selectRule = (
  lineage: readonly ExampleClass[],
  name: ExampleRuleName,
): string | undefined => {
  for (const cls of lineage) {
    const rule = cls.rules?.[name];
    if (rule !== undefined) {
      return rule;
    }
  }
  return undefined;
};

/** A chain headed by a rule, when there is one. */
const headed = (
  rule: string | undefined,
  chain: readonly string[],
): readonly string[] =>
  rule === undefined
    ? chain
    : [rule, ...chain.filter((predicate) => predicate !== rule)];

/**
 * The lineage's String properties whose lower-cased local name is in
 * `names`, in the order of `names`: the tier a chain falls to when a node
 * asserts none of its standard predicates (a class's own `name` property
 * names its instances).
 */
const selectNamedProperties = (
  lineage: readonly ExampleClass[],
  propertyByUri: ReadonlyMap<string, ExampleProperty>,
  names: readonly string[],
): string[] => {
  const ranked = new Map<string, number>();
  for (const cp of lineage.flatMap((cls) => cls.properties)) {
    const property = propertyByUri.get(cp.property);
    const rank = names.indexOf(localName(cp.property).toLowerCase());
    if (property?.range === "String" && rank !== -1) {
      ranked.set(cp.property, rank);
    }
  }
  return [...ranked.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([predicate]) => predicate);
};

/** Every chain of a class, from the rules its lineage states. */
export const selectChains = (
  lineage: readonly ExampleClass[],
  propertyByUri: ReadonlyMap<string, ExampleProperty>,
): Chains => {
  const rule = (name: ExampleRuleName) => selectRule(lineage, name);
  const named = (names: readonly string[]) =>
    selectNamedProperties(lineage, propertyByUri, names);
  const label = headed(rule("labelFrom"), [
    RDFS_LABEL,
    SKOS_PREF_LABEL,
    ...named(["name", "title"]),
  ]);
  const comment = headed(rule("commentFrom"), [
    RDFS_COMMENT,
    ...named(["summary"]),
  ]);
  const definition = headed(rule("definitionFrom"), [
    SKOS_DEFINITION,
    ...named(["description"]),
  ]);
  return {
    title: headed(rule("titleFrom"), label),
    label,
    comment,
    definition,
    description: [...new Set([...comment, ...definition, DCTERMS_DESCRIPTION])],
    location: headed(rule("locationFrom"), []),
    parent: headed(rule("parentFrom"), [SKOS_BROADER, DCTERMS_IS_PART_OF]),
    status: headed(rule("statusFrom"), []),
    version: headed(rule("versionFrom"), [OWL_VERSION_INFO]),
  };
};

/** A language map with at least one entry, else undefined. */
const asserted = (literals: LangMap | undefined): LangMap | undefined =>
  literals !== undefined && Object.keys(literals).length > 0
    ? literals
    : undefined;

/**
 * The literals among some values, keyed by language: the least of each
 * language, by lexical form ("10" before "9"), so a multi-valued property
 * answers the same on every request. Undefined when there is none.
 */
export const toLangMap = (
  values: readonly ExampleValue[],
): LangMap | undefined => {
  const map: Record<string, string> = {};
  for (const value of values.filter(isLiteral)) {
    const [lang, text] =
      typeof value === "object"
        ? [value.lang, value.text]
        : ["", String(value)];
    const current = map[lang];
    if (current === undefined || text < current) {
      map[lang] = text;
    }
  }
  return asserted(map);
};

/**
 * The literals a node asserts for one predicate, keyed by language. The three
 * descriptive predicates are the node's own language maps; any other answers
 * from its values.
 */
export const selectLiterals = (
  node: Described,
  predicate: string,
): LangMap | undefined => {
  switch (predicate) {
    case RDFS_LABEL:
      return asserted(node.labels);
    case RDFS_COMMENT:
      return asserted(node.comments);
    case SKOS_DEFINITION:
      return asserted(node.definitions);
    default:
      return toLangMap(node.values?.[predicate] ?? []);
  }
};

/** The first predicate in the chain with a literal, and its literals. */
export const selectSpeaking = (
  node: Described,
  chain: readonly string[],
): { readonly predicate: string; readonly literals: LangMap } | undefined => {
  for (const predicate of chain) {
    const literals = selectLiterals(node, predicate);
    if (literals !== undefined) {
      return { predicate, literals };
    }
  }
  return undefined;
};

/**
 * What a pointer slot can show for one predicate: its literals by language,
 * or, when it holds none, the IRIs it references in code-point order. Never
 * an embedded point.
 */
export const selectShown = (
  node: Described,
  predicate: string,
): {
  readonly literals: LangMap | undefined;
  readonly refs: readonly string[];
} => {
  const values = node.values?.[predicate] ?? [];
  return {
    literals: toLangMap(values),
    refs: [...new Set(values.filter(isRef).map((value) => value.ref))].sort(),
  };
};

/**
 * The properties a node of this lineage may show as facts, in display order:
 * every single-valued datatype property the class or an ancestor declares, by
 * local name. The one place presentation hints would change that order.
 */
export const selectFactProperties = (
  lineage: readonly ExampleClass[],
  propertyByUri: ReadonlyMap<string, ExampleProperty>,
): ExampleProperty[] => {
  const properties = new Map<string, ExampleProperty>();
  for (const cp of lineage.flatMap((cls) => cls.properties)) {
    const property = propertyByUri.get(cp.property);
    if (cp.singular && property?.kind === "DATATYPE") {
      properties.set(property.uri, property);
    }
  }
  return [...properties.values()].sort((a, b) =>
    localName(a.uri) < localName(b.uri) ? -1 : 1,
  );
};
