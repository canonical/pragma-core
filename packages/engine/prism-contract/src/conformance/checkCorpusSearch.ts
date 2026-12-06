import checkPaged from "./checkPaged.js";
import { PAGE_SELECTION } from "./constants.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";
import type { ConformanceExecute } from "./types.js";

const QUERY = `query ConformanceSearch($text: String!, $lang: String, $first: Int, $after: String) {
  search(text: $text, lang: $lang, first: $first, after: $after) { ${PAGE_SELECTION} }
}`;

/** Searches that must fail: a negative page size, a malformed language. */
const REFUSED = [
  { label: "first: -1", variables: { text: "item", first: -1 } },
  {
    label: "lang: 36 letters",
    variables: { text: "item", lang: "a".repeat(36) },
  },
  { label: 'lang: "en us"', variables: { text: "item", lang: "en us" } },
];

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: run every search
 * of the corpus, paged as `checkPaged` checks it, compare each with the
 * things it must find, in their order, and ask for a negative page size and
 * for malformed languages (36 letters, a space), which must fail.
 *
 * Returns one line per search that answers differently; an empty list means
 * the provider conforms.
 *
 * @note Impure: runs operations through `execute`.
 */
export default async function checkCorpusSearch(
  execute: ConformanceExecute,
): Promise<string[]> {
  const failures: string[] = [];
  for (const search of CONFORMANCE_CORPUS.search) {
    failures.push(
      ...(await checkPaged(
        execute,
        {
          label: `search(text: ${JSON.stringify(search.text)}${search.lang === undefined ? "" : `, lang: ${JSON.stringify(search.lang)}`})`,
          source: QUERY,
          variables:
            search.lang === undefined
              ? { text: search.text }
              : { text: search.text, lang: search.lang },
          read: (data) => data.search,
        },
        search.matches,
      )),
    );
  }
  for (const refused of REFUSED) {
    const answer = await execute(QUERY, refused.variables);
    if ((answer.errors ?? []).length === 0) {
      failures.push(`search(${refused.label}): expected an error, got none`);
    }
  }
  return failures;
}
