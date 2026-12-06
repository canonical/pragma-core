import checkPaged from "./checkPaged.js";
import { PAGE_SELECTION } from "./constants.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";
import type { ConformanceExecute, PagedTarget } from "./types.js";

/** The fields of a node's class, in the order `_meta.fields` gives them. */
const FIELDS_QUERY = `query ConformanceFields($id: ID!) {
  node(id: $id) { _meta { fields { name } } }
}`;

const buildClassList = (
  field: "superclasses" | "subclasses" | "properties",
  uri: string,
): PagedTarget => ({
  label: `${uri} ${field}`,
  // A ClassProperty has no `uri`: its field name, which `_meta.fields` gives
  // too, stands in for it.
  source: `query ConformanceClassList($uri: String!, $first: Int, $after: String) {
    ontologyClass(uri: $uri) { list: ${field}(first: $first, after: $after) { ${
      field === "properties"
        ? PAGE_SELECTION.replace("node { uri }", "node { uri: name }")
        : PAGE_SELECTION
    } } }
  }`,
  variables: { uri },
  read: (data) =>
    (data.ontologyClass as { list: unknown } | null)?.list ?? null,
});

const buildOntologyList = (field: "classes" | "properties"): PagedTarget => ({
  label: `ontology(prefix: ${JSON.stringify(CONFORMANCE_CORPUS.prefix)}) ${field}`,
  // An OntologyProperty is no Node, but it has a `uri` the selection reads.
  source: `query ConformanceOntologyList($prefix: String!, $first: Int, $after: String) {
    ontology(prefix: $prefix) { list: ${field}(first: $first, after: $after) { ${PAGE_SELECTION} } }
  }`,
  variables: { prefix: CONFORMANCE_CORPUS.prefix },
  read: (data) => (data.ontology as { list: unknown } | null)?.list ?? null,
});

/**
 * IRIs in code-point order, as the contract orders the namespace's lists. The
 * corpus IRIs are ASCII, where code-unit order, which `sort` uses, agrees.
 */
const sortByIri = (iris: readonly string[]): string[] => [...iris].sort();

/**
 * The properties each class with an instance in the corpus must list: the
 * field names of its first instance's `_meta.fields`, in their order, or the
 * reason they could not be read.
 */
const readClassFields = async (
  execute: ConformanceExecute,
): Promise<[string, readonly string[] | string][]> => {
  const firstInstances = new Map<string, string>();
  for (const node of CONFORMANCE_CORPUS.nodes) {
    if (!firstInstances.has(node.type)) {
      firstInstances.set(node.type, node.iri);
    }
  }
  const fields: [string, readonly string[] | string][] = [];
  for (const [cls, instance] of firstInstances) {
    const result = await execute(FIELDS_QUERY, { id: instance });
    const node = result.data?.node as
      | { _meta: { fields: readonly { name: string }[] } }
      | null
      | undefined;
    fields.push([
      cls,
      node === null || node === undefined
        ? `${instance} fields: ${(result.errors ?? []).map((error) => error.message).join("; ") || "no node"}`
        : node._meta.fields.map((field) => field.name),
    ]);
  }
  return fields;
};

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: the superclasses
 * and subclasses of each class the corpus lists, the properties of each class
 * with an instance (in the order of that instance's `_meta.fields`), and the
 * classes and properties of its namespace (by IRI), each paged as
 * `checkPaged` checks it.
 *
 * Returns one line per list that answers differently; an empty list means
 * the provider conforms.
 *
 * @note Impure: runs operations through `execute`.
 */
export default async function checkCorpusLists(
  execute: ConformanceExecute,
): Promise<string[]> {
  const failures: string[] = [];
  const targets: [PagedTarget, readonly string[]][] = [
    ...Object.entries(CONFORMANCE_CORPUS.superclasses).map(
      ([uri, expected]): [PagedTarget, readonly string[]] => [
        buildClassList("superclasses", uri),
        expected,
      ],
    ),
    ...Object.entries(CONFORMANCE_CORPUS.subclasses).map(
      ([uri, expected]): [PagedTarget, readonly string[]] => [
        buildClassList("subclasses", uri),
        expected,
      ],
    ),
    [
      buildOntologyList("classes"),
      sortByIri(CONFORMANCE_CORPUS.classes.map((cls) => cls.iri)),
    ],
    [
      buildOntologyList("properties"),
      sortByIri(CONFORMANCE_CORPUS.properties.map((property) => property.iri)),
    ],
  ];
  for (const [cls, fields] of await readClassFields(execute)) {
    if (typeof fields === "string") {
      failures.push(fields);
    } else {
      targets.push([buildClassList("properties", cls), fields]);
    }
  }
  for (const [target, expected] of targets) {
    failures.push(...(await checkPaged(execute, target, expected)));
  }
  return failures;
}
