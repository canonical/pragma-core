import { serializeSparqlString } from "../hardening/index.js";
import { RDF_TYPE } from "../shared/index.js";
import type { SearchGroup } from "./types.js";

/**
 * The key a row without a label or a description stands in with, so the
 * least key per node ignores it: every key starts with a digit, before `~`.
 * A row holds one of the two keys, and SPARQL's MIN fails on an unbound
 * value instead of skipping it.
 */
const ABSENT = "~";

/** A chain position as a fixed-width key prefix, so keys sort by it. */
const formatPosition = (index: number): string =>
  String(index).padStart(4, "0");

/**
 * The rows of one chain on the instances of one group: every literal of every
 * predicate of the chain, keyed so that the node's least key is the literal
 * the slots answer with. The key is the predicate's position in the chain
 * (the first predicate with a literal wins), then `0` for a literal tagged
 * with the language in any case, `1` for an untagged one, `2` and its tag for
 * any other (the tagged ones win, else the untagged ones, else the least
 * tag), then a space and the text (the least text wins), as `selectLexicals`
 * and `resolveText` choose. A key's text is after its first space.
 */
const buildChainRow = (
  typed: string,
  chain: readonly string[],
  lang: string,
  key: string,
): string => {
  const positions = chain
    .map((predicate, index) => `(<${predicate}> "${formatPosition(index)}")`)
    .join(" ");
  const tagged = `(LANG(?o) != "" && LCASE(LANG(?o)) = ${serializeSparqlString(lang.toLowerCase())})`;
  return `{ ${typed} VALUES (?p ?position) { ${positions} } ?s ?p ?o . FILTER(isLiteral(?o)) BIND(CONCAT(?position, IF(${tagged}, "0", IF(LANG(?o) = "", "1", CONCAT("2", LANG(?o)))), " ", STR(?o)) AS ?${key}) }`;
};

/**
 * The label row every instance has, which loses to any literal of its title
 * chain: the IRI's local name, or the whole IRI when that is empty, as
 * `resolveTitle` falls back.
 */
const buildFallbackRow = (typed: string, title: readonly string[]): string =>
  `{ ${typed} BIND(REPLACE(STR(?s), "^.*[#/]", "") AS ?local) BIND(CONCAT("${formatPosition(title.length)}1 ", IF(?local = "", STR(?s), ?local)) AS ?labelKey) }`;

/**
 * Build the query for the things a search may find, best first.
 *
 * For every instance of a group's types it computes the label and the
 * description the slots read in `lang` (the first predicate of each chain
 * with a literal, the literal the language chooses, the local-name fallback
 * of the label), then keeps the node when the lower-cased label or
 * description contains `needle`, a lower-cased text. Each node comes once,
 * with its tier (0 an equal label, 1 a label that starts with the needle, 2
 * a label that contains it, 3 a description that contains it), ordered by
 * tier, then by the lower-cased label, then by IRI, and cut to `limit`, so
 * the nodes left out are the ones that rank last.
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
  const rows = groups.flatMap((group) => {
    const typed = `VALUES ?type { ${group.types.map((type) => `<${type}>`).join(" ")} } ?s <${RDF_TYPE}> ?type . FILTER(isIRI(?s))`;
    return [
      ...(group.title.length === 0
        ? []
        : [buildChainRow(typed, group.title, lang, "labelKey")]),
      buildFallbackRow(typed, group.title),
      ...(group.description.length === 0
        ? []
        : [buildChainRow(typed, group.description, lang, "descriptionKey")]),
    ];
  });
  return `SELECT ?s ?tier WHERE {
  {
    SELECT ?s (MIN(COALESCE(?labelKey, "${ABSENT}")) AS ?labelMin) (MIN(COALESCE(?descriptionKey, "${ABSENT}")) AS ?descriptionMin)
    WHERE { ${rows.join("\n    UNION ")} }
    GROUP BY ?s
  }
  BIND(LCASE(STRAFTER(?labelMin, " ")) AS ?label)
  BIND(LCASE(STRAFTER(?descriptionMin, " ")) AS ?description)
  FILTER(CONTAINS(?label, ${text}) || CONTAINS(?description, ${text}))
  BIND(IF(?label = ${text}, 0, IF(STRSTARTS(?label, ${text}), 1, IF(CONTAINS(?label, ${text}), 2, 3))) AS ?tier)
}
ORDER BY ?tier ?label ?s
LIMIT ${limit}`;
}
