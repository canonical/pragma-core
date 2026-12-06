// =============================================================================
// A class's rdfs:label literals in every language, read from the store. The
// compiled IR keeps one label per class, so it can answer neither a language
// nor, between two compiles, the same label twice; the store holds them all.
// Every answer that names a class in a language reads these: the class's own
// `_meta.title` and `_meta.label`, `OntologyClass.label`, and the `category`
// slot of its instances.
// =============================================================================

import {
  DEFINITIONS_GRAPH,
  type SelectResult,
  type SPARQL,
  type Store,
  VALIDATION_GRAPH,
} from "@canonical/ke";
import DataLoader from "dataloader";
import type { Lexical } from "../resolver/index.js";
import {
  type ClassNode,
  type CompilerContext,
  RDFS_LABEL,
} from "../shared/index.js";
import { OWL_CLASS_NODE } from "./metaClass.js";

/** Loads a class's labels for one context. */
export type ClassLabelLoader = (
  node: ClassNode,
  ctx: CompilerContext,
) => Promise<Lexical[]>;

/** The labels the IR keeps for a class: its extracted label, if it has one. */
const extracted = (node: ClassNode): Lexical[] =>
  node.assertedLabel === undefined || node.assertedLabel.trim() === ""
    ? []
    : [{ value: node.assertedLabel, lang: "" }];

/**
 * Read the labels of every class in `uris` in one query. Empty and
 * whitespace-only labels are not labels: a class whose only label is one
 * falls through to its local name, so a name stays total. The store's
 * validation report sits in the union default graph; its triples are never a
 * class's labels. A store that keeps its definitions in DEFINITIONS_GRAPH
 * has its classes' labels read from that graph alone, as the compiler reads
 * every other definition: a label stated in the data is ignored.
 */
const queryLabels = async (
  store: Store,
  uris: readonly string[],
): Promise<Map<string, Lexical[]>> => {
  const result = (await store.query(
    `SELECT ?class ?label WHERE {
      VALUES ?class { ${uris.map((uri) => `<${uri}>`).join(" ")} }
      {
        GRAPH <${DEFINITIONS_GRAPH}> { ?class <${RDFS_LABEL}> ?label }
      } UNION {
        FILTER NOT EXISTS { GRAPH <${DEFINITIONS_GRAPH}> { ?anyS ?anyP ?anyO } }
        ?class <${RDFS_LABEL}> ?label .
        FILTER NOT EXISTS { GRAPH <${VALIDATION_GRAPH}> { ?class <${RDFS_LABEL}> ?label } }
      }
    }` as SPARQL<string>,
  )) as SelectResult;
  const labels = new Map<string, Lexical[]>(uris.map((uri) => [uri, []]));
  for (const row of result.termBindings) {
    const term = row.label;
    if (term?.termType === "Literal" && term.value.trim() !== "") {
      labels
        .get(row.class?.value as string)
        ?.push({ value: term.value, lang: term.language ?? "" });
    }
  }
  return labels;
};

/**
 * Create a loader of class labels. The classes asked for while one request
 * resolves are read together, in one query; each class's labels are then
 * kept with that context. A context is one request, so a store that changes
 * between requests is read afresh by the next one, exactly as the
 * request-mode entity loader is; a caller that keeps one context across a
 * store change keeps the labels it first read, and must create a new context
 * to see the change.
 *
 * A query that fails answers each class its extracted label, and is not
 * kept: the next field asks the store again. The meta-class, which is no
 * class of the graph, answers its label from the IR.
 */
export default function createClassLabelLoader(): ClassLabelLoader {
  const byContext = new WeakMap<
    CompilerContext,
    DataLoader<ClassNode, Lexical[], string>
  >();
  const loaderFor = (ctx: CompilerContext) => {
    let loader = byContext.get(ctx);
    if (loader === undefined) {
      const created: DataLoader<ClassNode, Lexical[], string> = new DataLoader(
        async (nodes) => {
          try {
            const labels = await queryLabels(
              await Promise.resolve(ctx.store),
              nodes.map((node) => node.uri),
            );
            return nodes.map((node) => labels.get(node.uri) as Lexical[]);
          } catch {
            // Not kept: cleared once this batch has answered.
            queueMicrotask(() => {
              for (const node of nodes) {
                created.clear(node);
              }
            });
            return nodes.map(extracted);
          }
        },
        { cacheKeyFn: (node) => node.uri },
      );
      loader = created;
      byContext.set(ctx, loader);
    }
    return loader;
  };
  return (node, ctx) =>
    node === OWL_CLASS_NODE
      ? Promise.resolve([{ value: node.label, lang: "" }])
      : loaderFor(ctx).load(node);
}
