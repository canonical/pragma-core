/**
 * Checking a provider serving the conformance corpus: do the lists of the
 * TBox come in the order the contract states, and page as it states?
 */

import { checkPaged, PAGE_SELECTION, type PagedTarget } from "./checkPaged.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";
import type { ConformanceExecute } from "./types.js";

const classList = (
  field: "superclasses" | "subclasses",
  uri: string,
): PagedTarget => ({
  label: `${uri} ${field}`,
  source: `query ConformanceClassList($uri: String!, $first: Int, $after: String) {
    ontologyClass(uri: $uri) { list: ${field}(first: $first, after: $after) { ${PAGE_SELECTION} } }
  }`,
  variables: { uri },
  read: (data) =>
    (data.ontologyClass as { list: unknown } | null)?.list ?? null,
});

const ontologyList = (field: "classes" | "properties"): PagedTarget => ({
  label: `ontology(prefix: ${JSON.stringify(CONFORMANCE_CORPUS.prefix)}) ${field}`,
  // An OntologyProperty is no Node, but it has a `uri` the selection reads.
  source: `query ConformanceOntologyList($prefix: String!, $first: Int, $after: String) {
    ontology(prefix: $prefix) { list: ${field}(first: $first, after: $after) { ${PAGE_SELECTION} } }
  }`,
  variables: { prefix: CONFORMANCE_CORPUS.prefix },
  read: (data) => (data.ontology as { list: unknown } | null)?.list ?? null,
});

/** IRIs in code-point order, as the contract orders the namespace's lists. */
const byIri = (iris: readonly string[]): string[] => [...iris].sort();

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: the superclasses
 * and subclasses of each class the corpus lists, and the classes and
 * properties of its namespace, each as one largest page, one default page and
 * a walk through small pages, against the order the contract states.
 *
 * Returns one line per list that answers differently; an empty list means
 * the provider conforms.
 *
 * @note Impure: runs operations through `execute`.
 */
export const checkCorpusLists = async (
  execute: ConformanceExecute,
): Promise<string[]> => {
  const targets: [PagedTarget, readonly string[]][] = [
    ...Object.entries(CONFORMANCE_CORPUS.superclasses).map(
      ([uri, expected]): [PagedTarget, readonly string[]] => [
        classList("superclasses", uri),
        expected,
      ],
    ),
    ...Object.entries(CONFORMANCE_CORPUS.subclasses).map(
      ([uri, expected]): [PagedTarget, readonly string[]] => [
        classList("subclasses", uri),
        expected,
      ],
    ),
    [
      ontologyList("classes"),
      byIri(CONFORMANCE_CORPUS.classes.map((cls) => cls.iri)),
    ],
    [
      ontologyList("properties"),
      byIri(CONFORMANCE_CORPUS.properties.map((property) => property.iri)),
    ],
  ];
  const failures: string[] = [];
  for (const [target, expected] of targets) {
    failures.push(...(await checkPaged(execute, target, expected)));
  }
  return failures;
};
