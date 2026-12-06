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
  type ClassNode,
  type CompilerContext,
  compareCodePoints,
  DEFAULT_LANG,
  type EntityValue,
  LIST_ARGS,
  type MappedIR,
} from "../shared/index.js";
import buildSearchQuery from "./buildSearchQuery.js";
import type {
  SearchGroup,
  SearchType,
  SlotReaders,
  TextChains,
} from "./types.js";

/**
 * An engine limit, not a rule of the contract: how many matches one search
 * loads and ranks. The store ranks every match by the contract's order
 * first, so the ones past it are the ones that rank last.
 */
const MAX_SEARCH_CANDIDATES = 1000;

/**
 * An engine limit, not a rule of the contract: the longest text a search
 * accepts, in UTF-16 code units, which bounds the query it sends.
 */
const MAX_SEARCH_TEXT = 256;

/**
 * The language tags a search accepts: the shape of a BCP 47 tag (a primary
 * subtag of letters, then subtags of letters and digits, each of one to eight
 * characters, joined by `-`), at most 35 characters long, the longest tag BCP
 * 47 asks implementations to handle.
 */
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const MAX_LANGUAGE_TAG = 35;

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
 * Whether a text holds half of a surrogate pair alone, which no well-formed
 * literal holds, so such a text matches nothing.
 */
const hasLoneSurrogate = (text: string): boolean => /\p{Surrogate}/u.test(text);

/** The tier a lower-cased label or description gives a lower-cased text. */
const selectTier = (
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

/**
 * The types of the IR grouped by the chains their label and description
 * read, so the query holds each chain once.
 */
const groupTypes = (mapped: MappedIR, readers: SlotReaders): SearchGroup[] => {
  const groups = new Map<string, TextChains & { types: SearchType[] }>();
  for (const type of mapped.types.values()) {
    // Every mapped type is minted from a concrete class of the IR.
    const node = mapped.ir.classes.get(type.owlUri) as ClassNode;
    const chains = readers.textChains(type.graphqlName);
    const key = JSON.stringify([chains.title, chains.description]);
    const served = { uri: type.owlUri, depth: node.ancestors.length };
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { ...chains, types: [served] });
    } else {
      group.types.push(served);
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    types: group.types.sort((a, b) => compareCodePoints(a.uri, b.uri)),
  }));
};

/**
 * Build `Query.search` over a compiled IR: the instances whose label or
 * description, read in the requested language exactly as `slots.label` and
 * `slots.description` read them, contains the text, both lower-cased. The
 * order is the contract's: an equal label, then a label that starts with the
 * text, a label that contains it, a description that contains it; within
 * each, by the lower-cased label, then by IRI, in code-point order.
 *
 * The store finds and ranks the matches (see `buildSearchQuery`), and the
 * reader's text reaches the query only as a string literal written by
 * `serializeSparqlString`. The matches it answers are read again through the
 * slots before they are ranked and paged.
 *
 * Each call reads every instance's label and description in the store, so
 * the HTTP handler allows a bounded number of `search` selections per
 * request (`DEFAULT_MAX_SEARCHES`).
 *
 * @note Impure — the resolver queries the store and loads entities.
 */
export default function buildSearchField(
  mapped: MappedIR,
  readers: SlotReaders,
  nodeConnection: () => GraphQLObjectType,
): GraphQLFieldConfig<unknown, CompilerContext> {
  const groups = groupTypes(mapped, readers);
  const readKey = (ranked: Ranked): string => ranked.entity.uri as string;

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
    const lang = args.lang ?? DEFAULT_LANG;
    if (lang.length > MAX_LANGUAGE_TAG || !LANGUAGE_TAG.test(lang)) {
      throw new GraphQLError(
        `Argument "lang" must be a language tag of at most ${MAX_LANGUAGE_TAG} characters`,
      );
    }
    const needle = text.toLowerCase();
    if (needle === "" || hasLoneSurrogate(needle) || groups.length === 0) {
      return [];
    }
    const store = await Promise.resolve(ctx.store);
    const result = (await store.query(
      buildSearchQuery(
        groups,
        needle,
        lang,
        MAX_SEARCH_CANDIDATES,
      ) as SPARQL<string>,
    )) as SelectResult;
    const candidates = result.termBindings.map((row) => row.s?.value as string);
    return unwrapEntities(await ctx.entityLoader.loadMany(candidates))
      .flatMap((entity): Ranked[] => {
        const label = readers.label(entity, lang).toLowerCase();
        const tier = selectTier(
          label,
          readers.description(entity, lang)?.toLowerCase() ?? null,
          needle,
        );
        return tier === undefined ? [] : [{ entity, tier, label }];
      })
      .sort(
        (a, b) =>
          a.tier - b.tier ||
          compareCodePoints(a.label, b.label) ||
          compareCodePoints(readKey(a), readKey(b)),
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
      "The things whose label or description, read in `lang` as their slots read them, contains `text`, ignoring case: an equal label first, then a label that starts with it, a label that contains it, a description that contains it; within each by the lower-cased label, then by IRI. `text` is literal and trimmed; an empty one matches nothing. `lang` must be a language tag of at most 35 characters. `first` defaults to 50 and is capped at 100.",
    resolve: async (_parent, args: SearchArgs, ctx: CompilerContext) => {
      const ranked = await search(args, ctx);
      const page = connectionOfList(ranked, readKey, args);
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
