/**
 * Checking a provider serving the conformance corpus: does every search find
 * exactly the things the corpus expects, in its order, and page through them
 * as the contract states?
 */

import { checkPaged, PAGE_SELECTION } from "./checkPaged.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";
import type { ConformanceExecute } from "./types.js";

const QUERY = `query ConformanceSearch($text: String!, $lang: String, $first: Int, $after: String) {
  search(text: $text, lang: $lang, first: $first, after: $after) { ${PAGE_SELECTION} }
}`;

/** The search the negative page size is asked of. */
const NEGATIVE_FIRST = { text: "item", first: -1 };

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: run every search
 * of the corpus as one largest page, one default page and a walk through
 * small pages, compare each with the things it must find, and ask for a
 * negative page size, which must fail.
 *
 * Returns one line per search that answers differently; an empty list means
 * the provider conforms.
 *
 * @note Impure: runs operations through `execute`.
 */
export const checkCorpusSearch = async (
  execute: ConformanceExecute,
): Promise<string[]> => {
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
  const negative = await execute(QUERY, NEGATIVE_FIRST);
  if ((negative.errors ?? []).length === 0) {
    failures.push("search(first: -1): expected an error, got none");
  }
  return failures;
};
