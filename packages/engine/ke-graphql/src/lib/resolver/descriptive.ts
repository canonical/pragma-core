// =============================================================================
// Generic descriptive fields: the predicate selection and the language
// resolution behind `_meta.title`, `_meta.label`, `_meta.comment`, and
// `_meta.definition`.
//
// Every node — embeddable or not — reaches these through `_meta`, so a lens can
// render any provider's data without an inline fragment on a concrete type.
// Each field resolves through a FIXED predicate chain decided once, at compile
// time:
//
//   1. the class's annotated source predicate, when the ontology declares one
//      (graphql:titleFrom / labelFrom / commentFrom / definitionFrom, nearest
//      ancestor wins) — ahead of the canonical tier on purpose: the override
//      must beat rdfs:label, or it is useless exactly when both exist;
//   2. the canonical rdfs/skos predicates, in the order given — the contract's
//      own currency, which wins whenever the instance asserts one and nothing
//      is annotated;
//   3. then a fallback tier of the class's own String properties, matched by
//      lower-cased OWL LOCAL NAME so that a provider whose instances carry no
//      rdfs:label still renders human text.
//
// Local-name matching keeps this package provider-neutral: no ontology-specific
// predicate IRI appears here, and ds:name / cs:name / any future foo:name all
// resolve identically.
//
// ── LANGUAGE RESOLUTION POLICY ─────────────────────────────────────────────
// `label`/`comment`/`definition` resolve: EXACT tag match (case-insensitive),
// ELSE the untagged literals. A *tagged* literal only ever answers its own
// exact tag — `en` never matches `en-GB`.
//
// The untagged tier is load-bearing. An exact-tag-only rule would null out
// the entire corpus: every literal in this package's fixtures and in the
// ds:/cs: data is untagged, and ke drops empty language tags when it
// canonicalizes a literal. The reasoning: an untagged plain literal asserts
// "no language stated", which is not the same claim as "stated in some other
// language". `title` stacks its remaining fallback tiers (any-tag literal,
// then the IRI local name) on top of that.
// =============================================================================

import {
  COMMENT_LOCAL_NAMES,
  compareCodePoints,
  DEFINITION_LOCAL_NAMES,
  type GraphqlClassOverlay,
  getLocalName,
  LABEL_LOCAL_NAMES,
  type OntologyIR,
  type PropertyNode,
  RDFS_COMMENT,
  RDFS_LABEL,
  SKOS_DEFINITION,
  SKOS_PREF_LABEL,
  type TripleSet,
} from "../shared/index.js";

/**
 * The class-to-property annotation terms a class may declare: the four
 * descriptive sources and the four slot sources.
 */
export type AnnotatedSourceField = keyof Pick<
  GraphqlClassOverlay,
  | "titleFrom"
  | "labelFrom"
  | "commentFrom"
  | "definitionFrom"
  | "locationFrom"
  | "parentFrom"
  | "statusFrom"
  | "versionFrom"
>;

/** Every annotated source term, in one list. */
const ANNOTATED_SOURCE_FIELDS: readonly AnnotatedSourceField[] = [
  "titleFrom",
  "labelFrom",
  "commentFrom",
  "definitionFrom",
  "locationFrom",
  "parentFrom",
  "statusFrom",
  "versionFrom",
];

/**
 * The class's annotated source predicate for one field or slot: the class's
 * own declaration wins, else the nearest ancestor's — annotating a root class
 * covers its whole tree, and a subclass re-declaration overrides it. Nearest
 * is by distance up the superclass graph; two ancestors at the same distance
 * that both declare one are settled by IRI, the lesser winning, so the answer
 * does not depend on the order the superclasses were read in. Undefined when
 * nothing up the chain declares one. Pure.
 */
export const selectAnnotatedSource = (
  classUri: string | undefined,
  ir: OntologyIR,
  field: AnnotatedSourceField,
): string | undefined =>
  classUri === undefined
    ? undefined
    : selectAnnotatedSources(classUri, ir)[field];

/** Every annotated source of a class, found in one walk, by frozen IR. */
const sourcesByIr = new WeakMap<
  OntologyIR,
  Map<string, Partial<Record<AnnotatedSourceField, string>>>
>();

/**
 * Every annotated source a class resolves to, by the rule of
 * {@link selectAnnotatedSource}, in one walk up the superclass graph, kept
 * per compiled IR: the walk is linear in the class's ancestors, and runs once
 * per class however many fields read it.
 */
const selectAnnotatedSources = (
  classUri: string,
  ir: OntologyIR,
): Partial<Record<AnnotatedSourceField, string>> => {
  let cache = sourcesByIr.get(ir);
  if (cache === undefined) {
    cache = new Map();
    sourcesByIr.set(ir, cache);
  }
  const cached = cache.get(classUri);
  if (cached !== undefined) {
    return cached;
  }
  const sources: Partial<Record<AnnotatedSourceField, string>> = {};
  const seen = new Set<string>([classUri]);
  let level = [classUri];
  while (level.length > 0) {
    for (const uri of [...level].sort()) {
      const overlay = ir.graphql.classes.get(uri) ?? {};
      for (const field of ANNOTATED_SOURCE_FIELDS) {
        const value = overlay[field];
        if (value !== undefined && sources[field] === undefined) {
          sources[field] = value;
        }
      }
    }
    const next: string[] = [];
    for (const uri of level) {
      for (const parent of ir.classes.get(uri)?.superclasses ?? []) {
        if (!seen.has(parent)) {
          seen.add(parent);
          next.push(parent);
        }
      }
    }
    level = next;
  }
  cache.set(classUri, sources);
  return sources;
};

/** The predicate chains of the four descriptive fields of one class. */
export interface DescriptiveChains {
  readonly title: readonly string[];
  readonly label: readonly string[];
  readonly comment: readonly string[];
  readonly definition: readonly string[];
}

/** A chain headed by an annotated source, when there is one. Pure. */
export const headChain = (
  head: string | undefined,
  chain: readonly string[],
): readonly string[] => (head ? [...new Set([head, ...chain])] : chain);

/**
 * The chains `_meta.title`, `label`, `comment` and `definition` read for one
 * class: the annotated source heads each, then the canonical predicates, then
 * the class's own String properties matched by local name. `title` builds on
 * the effective label chain. A class that is undefined gets the canonical
 * tiers alone. Pure.
 */
export const selectDescriptiveChains = (
  classUri: string | undefined,
  ir: OntologyIR,
): DescriptiveChains => {
  const label = headChain(
    selectAnnotatedSource(classUri, ir, "labelFrom"),
    selectDescriptivePredicates(
      classUri,
      ir,
      [RDFS_LABEL, SKOS_PREF_LABEL],
      LABEL_LOCAL_NAMES,
    ),
  );
  return {
    title: headChain(selectAnnotatedSource(classUri, ir, "titleFrom"), label),
    label,
    comment: headChain(
      selectAnnotatedSource(classUri, ir, "commentFrom"),
      selectDescriptivePredicates(
        classUri,
        ir,
        [RDFS_COMMENT],
        COMMENT_LOCAL_NAMES,
      ),
    ),
    definition: headChain(
      selectAnnotatedSource(classUri, ir, "definitionFrom"),
      selectDescriptivePredicates(
        classUri,
        ir,
        [SKOS_DEFINITION],
        DEFINITION_LOCAL_NAMES,
      ),
    ),
  };
};

/**
 * Is this property a plain String datatype? Only String-valued predicates can
 * back a descriptive field — an Int or an object range would need coercion the
 * generic field deliberately does not perform.
 */
const isStringScalar = (property: PropertyNode | undefined): boolean =>
  property !== undefined &&
  property.range.kind === "scalar" &&
  property.range.graphqlScalar === "String";

/**
 * Select, in resolution order, the predicates that back a descriptive field
 * for one class: the `universal` canonical predicates verbatim and first, then
 * the class's own (and inherited) String properties whose lower-cased OWL local
 * name appears in `localNames`, ordered by that table. Unranked own properties
 * are dropped; duplicates collapse to their earliest position, so the canonical
 * tier always wins. Pure.
 */
export const selectDescriptivePredicates = (
  classUri: string | undefined,
  ir: OntologyIR,
  universal: readonly string[],
  localNames: readonly string[],
): string[] => {
  const node = classUri === undefined ? undefined : ir.classes.get(classUri);
  const ranked: Array<{ uri: string; rank: number }> = [];
  for (const uri of node?.allProperties ?? []) {
    if (!isStringScalar(ir.properties.get(uri))) {
      continue;
    }
    const rank = localNames.indexOf(getLocalName(uri).toLowerCase());
    if (rank !== -1) {
      ranked.push({ uri, rank });
    }
  }
  // Array#sort is stable, so equal ranks preserve declaration order.
  ranked.sort((a, b) => a.rank - b.rank);
  return [...new Set([...universal, ...ranked.map((entry) => entry.uri)])];
};

/**
 * One literal candidate for a descriptive field: its lexical value and its
 * language tag, normalized to "" when the literal is untagged.
 *
 * "" rather than undefined is deliberate. It is the single representation of
 * "no language stated" (ke drops empty tags when it canonicalizes a literal),
 * and it makes the title ordering key a plain concatenation — "" sorts before
 * every real tag, so untagged-first ordering falls out of string comparison
 * with no per-item conditional to get wrong.
 */
export interface Lexical {
  value: string;
  lang: string;
}

/**
 * Collect the literals of the FIRST predicate in the chain that has any. Pure.
 *
 * First-with-any, not first-value: once a predicate speaks, its whole value set
 * is the candidate pool, so `lang` selection happens WITHIN one predicate
 * rather than across two of them. A predicate with only URI or blank-node
 * objects contributes nothing and the walk continues.
 */
export const selectLexicals = (
  triples: TripleSet,
  predicates: readonly string[],
): Lexical[] => {
  for (const predicate of predicates) {
    const lexicals: Lexical[] = [];
    for (const value of triples.get(predicate) ?? []) {
      if (value.kind === "literal") {
        lexicals.push({ value: value.value, lang: value.language ?? "" });
      }
    }
    if (lexicals.length > 0) {
      return lexicals;
    }
  }
  return [];
};

/**
 * The first predicate in the chain that has any literal: the one
 * {@link selectLexicals} reads. Undefined when none does. Pure.
 */
export const selectSpeakingPredicate = (
  triples: TripleSet,
  predicates: readonly string[],
): string | undefined =>
  predicates.find((predicate) =>
    (triples.get(predicate) ?? []).some((value) => value.kind === "literal"),
  );

/**
 * Tag comparison: case-insensitive and EXACT. `en` does NOT match `en-GB` —
 * BCP 47 fallback is a policy the caller can add, never one this layer
 * silently applies.
 */
const tagMatches = (tag: string, want: string): boolean =>
  tag !== "" && tag.toLowerCase() === want.toLowerCase();

/**
 * The smallest item by `key` in code-point order, or undefined for an empty
 * list. Least (not first-encountered) because CONSTRUCT result order is not
 * guaranteed: a multi-valued predicate must answer the same value on every
 * request. Code-point order, as the store orders strings, so search's query
 * picks the same label.
 */
const pickLeastBy = <T>(
  items: readonly T[],
  key: (item: T) => string,
): T | undefined => {
  let best: T | undefined;
  let bestKey = "";
  for (const item of items) {
    const candidate = key(item);
    if (best === undefined || compareCodePoints(candidate, bestKey) < 0) {
      best = item;
      bestKey = candidate;
    }
  }
  return best;
};

/** A Lexical's own value, as the ordering key. */
const getValueKey = (lexical: Lexical): string => lexical.value;

/**
 * Sort key ordering untagged literals ahead of tagged ones, then by tag, then
 * by value — a (lang, value) tuple ordering in which the untagged key ""
 * sorts before every real tag. The NUL separator cannot occur in a language
 * tag, so the two components never bleed into each other.
 */
const getTitleKey = (lexical: Lexical): string =>
  `${lexical.lang}\u0000${lexical.value}`;

/**
 * `label(lang)` — the exact-tag literals if the entity has any, else the
 * untagged ones (the untagged tier documented above). Null when neither
 * exists: a caller that needs a total field asks for `title` instead. Pure.
 *
 * An empty-string literal is a value, not a miss, and is returned as-is.
 */
export const resolveLabel = (
  lexicals: readonly Lexical[],
  lang: string,
): string | null => {
  const exact = lexicals.filter((lexical) => tagMatches(lexical.lang, lang));
  const pool =
    exact.length > 0
      ? exact
      : lexicals.filter((lexical) => lexical.lang === "");
  return pickLeastBy(pool, getValueKey)?.value ?? null;
};

/**
 * A value-per-language field: the value tagged `lang`, else the untagged
 * one, else the least by (tag, value), so a query that names no language
 * still gets a value whenever there is one. Null only when there is none.
 * Pure.
 */
export const resolveText = (
  lexicals: readonly Lexical[],
  lang: string,
): string | null =>
  resolveLabel(lexicals, lang) ??
  pickLeastBy(lexicals, getTitleKey)?.value ??
  null;

/**
 * `title(lang)` — TOTAL by construction, so the non-null field is safe:
 * {@link resolveText}, else the IRI's local name, else the whole IRI when
 * that local name is empty, else the GraphQL type name when the value has no
 * IRI at all (an embedded blank node). Pure.
 */
export const resolveTitle = (
  lexicals: readonly Lexical[],
  lang: string,
  uri: string | null,
  typename: string,
): string => {
  const literal = resolveText(lexicals, lang);
  if (literal !== null) {
    return literal;
  }
  if (uri === null) {
    return typename;
  }
  const local = getLocalName(uri);
  return local === "" ? uri : local;
};
