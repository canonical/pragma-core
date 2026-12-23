import { serializeSparqlString } from "../hardening/index.js";
import { RDF_TYPE } from "../shared/index.js";
import type { SearchGroup, SearchType } from "./types.js";

/**
 * The key a node without a label or a description literal stands in with, so
 * the least key per node ignores it: every key starts with a digit, before
 * `~`. SPARQL's MIN fails on an unbound value instead of skipping it.
 */
const ABSENT = "~";

/** A chain position as a fixed-width key prefix, so keys sort by it. */
const formatPosition = (index: number): string =>
  String(index).padStart(4, "0");

/** The class IRIs of some types, as a list of IRI terms for VALUES. */
const formatTypes = (types: readonly SearchType[]): string =>
  types.map((type) => `<${type.uri}>`).join(" ");

/**
 * The rows of one chain for the instances served as one group's types:
 * every literal of every predicate of the chain, keyed so that the node's
 * least key is the literal the slots answer with. The key is the predicate's
 * position in the chain (the first predicate with a literal wins), then `0`
 * for a literal tagged with the language in any case, `1` for an untagged
 * one, `2` and its tag for any other (the tagged ones win, else the untagged
 * ones, else the least tag), then a space and the text (the least text wins),
 * as `selectLexicals` and `resolveText` choose. A key's text is after its
 * first space.
 */
const buildChainRow = (
  types: readonly SearchType[],
  chain: readonly string[],
  lang: string,
  key: string,
): string => {
  const positions = chain
    .map((predicate, index) => `(<${predicate}> "${formatPosition(index)}")`)
    .join(" ");
  const tagged = `(LANG(?o) != "" && LCASE(LANG(?o)) = ${serializeSparqlString(lang.toLowerCase())})`;
  return `{ VALUES ?type { ${formatTypes(types)} } VALUES (?p ?position) { ${positions} } ?s ?p ?o . FILTER(isLiteral(?o)) BIND(CONCAT(?position, IF(${tagged}, "0", IF(LANG(?o) = "", "1", CONCAT("2", LANG(?o)))), " ", STR(?o)) AS ?${key}) }`;
};

/**
 * The instances and the one type each is served as, as the entity loader
 * chooses it: of its asserted concrete types, the one with the most
 * ancestors, then the least IRI.
 */
const buildServedTypes = (types: readonly SearchType[]): string => {
  const table = types.map((type) => `(<${type.uri}> ${type.depth})`).join(" ");
  return `{ SELECT ?s ?type WHERE {
        VALUES (?type ?depth) { ${table} } ?s <${RDF_TYPE}> ?type . FILTER(isIRI(?s))
        FILTER NOT EXISTS { VALUES (?rival ?rivalDepth) { ${table} } ?s <${RDF_TYPE}> ?rival . FILTER(?rivalDepth > ?depth || (?rivalDepth = ?depth && STR(?rival) < STR(?type))) }
      } }`;
};

/**
 * Build the query for the things a search may find, best first.
 *
 * For every instance it takes the type the entity loader serves it as and
 * computes, from that type's chains, the label and the description the slots
 * read in `lang`: the first predicate of each chain with a literal, the
 * literal the language chooses, and for a label with none, the IRI's local
 * name, or the whole IRI when that is empty. It keeps the node when the
 * lower-cased label or description contains `needle`, a lower-cased text.
 * Each node comes once, with its tier (0 an equal label, 1 a label that
 * starts with the needle, 2 a label that contains it, 3 a description that
 * contains it), ordered by tier, then by the lower-cased label, then by IRI,
 * and cut to `limit`, so the nodes left out are the ones that rank last.
 *
 * `needle` and `lang` reach the query only as string literals written by
 * `serializeSparqlString`, so no text a client chose is read as syntax.
 * Pure.
 */
export default function buildSearchQuery(
  groups: readonly SearchGroup[],
  needle: string,
  lang: string,
  limit: number,
): string {
  const text = serializeSparqlString(needle);
  const rows = groups.flatMap((group) => [
    ...(group.title.length === 0
      ? []
      : [buildChainRow(group.types, group.title, lang, "labelKey")]),
    ...(group.description.length === 0
      ? []
      : [
          buildChainRow(group.types, group.description, lang, "descriptionKey"),
        ]),
  ]);
  const described =
    rows.length === 0 ? "" : `OPTIONAL { ${rows.join("\n      UNION ")} }`;
  return `SELECT ?s ?tier WHERE {
  {
    SELECT ?s (MIN(COALESCE(?labelKey, "${ABSENT}")) AS ?labelMin) (MIN(COALESCE(?descriptionKey, "${ABSENT}")) AS ?descriptionMin)
    WHERE {
      ${buildServedTypes(groups.flatMap((group) => group.types))}
      ${described}
    }
    GROUP BY ?s
  }
  BIND(LCASE(IF(?labelMin = "${ABSENT}", IF(REPLACE(STR(?s), "^.*[#/]", "") = "", STR(?s), REPLACE(STR(?s), "^.*[#/]", "")), STRAFTER(?labelMin, " "))) AS ?label)
  BIND(LCASE(STRAFTER(?descriptionMin, " ")) AS ?description)
  FILTER(CONTAINS(?label, ${text}) || CONTAINS(?description, ${text}))
  BIND(IF(?label = ${text}, 0, IF(STRSTARTS(?label, ${text}), 1, IF(CONTAINS(?label, ${text}), 2, 3))) AS ?tier)
}
ORDER BY ?tier ?label ?s
LIMIT ${limit}`;
}
