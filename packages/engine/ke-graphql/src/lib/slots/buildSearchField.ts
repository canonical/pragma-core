// =============================================================================
// Search: the root field that finds things by the words their slots show.
//
// A node matches when its label or its description, read in the requested
// language exactly as `slots.label` and `slots.description` read them,
// contains the text, both in their Unicode lower-case form. The order is the
// contract's: an equal label, then a label that starts with the text, then a
// label that contains it, then a description that contains it; within each,
// by the lower-cased label, then by IRI, both in code-point order.
//
// The store is asked first for candidates, and the reader's text never
// reaches the query as text: both sides are compared percent-encoded
// (SPARQL's ENCODE_FOR_URI, mirrored here), so the query only ever holds
// unreserved characters and `%`. Encoding maps each character to a fixed
// string, so every true match is a candidate; a candidate that is no true
// match (a match across an escape, a predicate another class reads) is
// dropped once the slots read it.
// =============================================================================

import type { SelectResult, SPARQL } from "@canonical/ke";
import {
  GraphQLError,
  type GraphQLFieldConfig,
  GraphQLNonNull,
  type GraphQLObjectType,
  GraphQLString,
} from "graphql";
import { connectionOfList, unwrapEntities } from "../resolver/index.js";
import {
  type CompilerContext,
  DEFAULT_LANG,
  type EntityValue,
  LIST_ARGS,
  type MappedIR,
  RDF_TYPE,
} from "../shared/index.js";
import type { SlotReaders } from "./buildSlotsSchema.js";

/**
 * An engine limit, not a rule of the contract: how many candidates one search
 * loads and ranks, so a text that matches most of the graph cannot stall a
 * request. The store ranks them first by the same tiers on the raw literals,
 * so the matches it leaves out are the weakest; past it, a search may miss
 * things that rank last.
 */
const MAX_SEARCH_CANDIDATES = 1000;

/**
 * An engine limit, not a rule of the contract: the longest text a search
 * accepts, in UTF-16 code units, which bounds the query it sends.
 */
const MAX_SEARCH_TEXT = 256;

/** Arguments of `Query.search`. */
interface SearchArgs {
  text: string;
  first?: number | null;
  after?: string | null;
  lang?: string | null;
}

/** A matching node and what it is ranked by. */
interface Ranked {
  entity: EntityValue;
  tier: number;
  label: string;
}

/**
 * Percent-encode as SPARQL's ENCODE_FOR_URI does: every character but the
 * unreserved ones (letters, digits, `-`, `.`, `_`, `~`) as the `%XX` of each
 * of its UTF-8 bytes, in upper case. Throws a URIError on a lone surrogate.
 */
const encodeForUri = (value: string): string =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** The tier a lower-cased label or description gives a lower-cased text. */
const rankOf = (
  label: string,
  description: string | null,
  needle: string,
): number | undefined =>
  label === needle
    ? 0
    : label.startsWith(needle)
      ? 1
      : label.includes(needle)
        ? 2
        : description?.includes(needle)
          ? 3
          : undefined;

/** Code-point order of two strings, for a sort. */
const compareStrings = (a: string, b: string): number =>
  Number(a > b) - Number(a < b);

/**
 * The query for the candidates of an encoded needle: the IRIs typed with a
 * concrete class, with a literal on a label predicate or a local name (the
 * label's last tier) or a literal on a description predicate that contains
 * it, best tier first, then by IRI, cut to MAX_SEARCH_CANDIDATES.
 */
const candidatesQuery = (
  types: readonly string[],
  readers: SlotReaders,
  encoded: string,
): string => {
  const iris = (values: readonly string[]) =>
    values.map((value) => `<${value}>`).join(" ");
  const typed = `VALUES ?type { ${iris(types)} } ?s <${RDF_TYPE}> ?type . FILTER(isIRI(?s))`;
  const literal = (predicates: readonly string[]) =>
    `VALUES ?p { ${iris(predicates)} } ?s ?p ?o . FILTER(isLiteral(?o)) BIND(ENCODE_FOR_URI(LCASE(STR(?o))) AS ?t)`;
  return `SELECT ?s (MIN(?rank) AS ?best) WHERE {
    { ${typed} ${literal(readers.labelPredicates)} BIND(0 AS ?tier) }
    UNION { ${typed} BIND(ENCODE_FOR_URI(LCASE(REPLACE(STR(?s), "^.*[#/]", ""))) AS ?t) BIND(0 AS ?tier) }
    UNION { ${typed} ${literal(readers.descriptionPredicates)} BIND(3 AS ?tier) }
    FILTER(CONTAINS(?t, "${encoded}"))
    BIND(IF(?tier = 3, 3, IF(?t = "${encoded}", 0, IF(STRSTARTS(?t, "${encoded}"), 1, 2))) AS ?rank)
  }
  GROUP BY ?s
  ORDER BY ?best ?s
  LIMIT ${MAX_SEARCH_CANDIDATES}`;
};

/**
 * Build `Query.search` over a compiled IR: the things whose label or
 * description contains a text, best match first, paged by `first`/`after`.
 *
 * @note Impure — the resolver queries the store and loads entities.
 */
export default function buildSearchField(
  mapped: MappedIR,
  readers: SlotReaders,
  nodeConnection: () => GraphQLObjectType,
): GraphQLFieldConfig<unknown, CompilerContext> {
  const types = [...mapped.types.values()].map((type) => type.owlUri).sort();
  const keyOf = (ranked: Ranked): string => ranked.entity.uri as string;

  const search = async (
    args: SearchArgs,
    ctx: CompilerContext,
  ): Promise<Ranked[]> => {
    const text = args.text.trim();
    if (text.length > MAX_SEARCH_TEXT) {
      throw new GraphQLError(
        `Argument "text" must be at most ${MAX_SEARCH_TEXT} characters`,
      );
    }
    const needle = text.toLowerCase();
    let encoded: string;
    try {
      encoded = encodeForUri(needle);
    } catch {
      // A lone surrogate is in no well-formed literal: nothing matches it.
      return [];
    }
    if (needle === "" || types.length === 0) {
      return [];
    }
    const store = await Promise.resolve(ctx.store);
    const result = (await store.query(
      candidatesQuery(types, readers, encoded) as SPARQL<string>,
    )) as SelectResult;
    const candidates = result.termBindings.map((row) => row.s?.value as string);
    const lang = args.lang ?? DEFAULT_LANG;
    return unwrapEntities(await ctx.entityLoader.loadMany(candidates))
      .flatMap((entity): Ranked[] => {
        const label = readers.label(entity, lang).toLowerCase();
        const tier = rankOf(
          label,
          readers.description(entity, lang)?.toLowerCase() ?? null,
          needle,
        );
        return tier === undefined ? [] : [{ entity, tier, label }];
      })
      .sort(
        (a, b) =>
          a.tier - b.tier ||
          compareStrings(a.label, b.label) ||
          compareStrings(keyOf(a), keyOf(b)),
      );
  };

  return {
    type: new GraphQLNonNull(nodeConnection()),
    args: {
      text: { type: new GraphQLNonNull(GraphQLString) },
      ...LIST_ARGS,
      lang: { type: GraphQLString, default: { value: DEFAULT_LANG } },
    },
    description:
      "The things whose label or description, read in `lang` as their slots read them, contains `text`, ignoring case: an equal label first, then a label that starts with it, a label that contains it, a description that contains it; within each by the lower-cased label, then by IRI. `text` is literal and trimmed; an empty one matches nothing. `first` defaults to 50 and is capped at 100.",
    resolve: async (_parent, args: SearchArgs, ctx: CompilerContext) => {
      const ranked = await search(args, ctx);
      const page = connectionOfList(ranked, keyOf, args);
      return {
        ...page,
        edges: page.edges.map((edge) => ({
          node: edge.node.entity,
          cursor: edge.cursor,
        })),
      };
    },
  };
}
