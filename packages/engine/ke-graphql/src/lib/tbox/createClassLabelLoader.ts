// =============================================================================
// A class's rdfs:label literals in every language, read from the store. The
// compiled IR keeps one label per class, so it can answer neither a language
// nor, between two compiles, the same label twice; the store holds them all.
// Every answer that names a class in a language reads these: the class's own
// `_meta.title` and `_meta.label`, `OntologyClass.label`, and the `category`
// slot of its instances.
// =============================================================================

import {
  type SelectResult,
  type SPARQL,
  type Store,
  VALIDATION_GRAPH,
} from "@canonical/ke";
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

/**
 * Create a loader of class labels. Labels are read once per class per
 * context and kept with that context: a context is one request, so a store
 * that changes between requests is read afresh by the next one, exactly as
 * the request-mode entity loader is. A caller that keeps one context across a
 * store change keeps the labels it first read, and must create a new context
 * to see the change. The meta-class, which is no class of the graph, answers
 * its label from the IR.
 */
export default function createClassLabelLoader(): ClassLabelLoader {
  const byContext = new WeakMap<
    CompilerContext,
    Map<string, Promise<Lexical[]>>
  >();
  return (node, ctx) => {
    if (node === OWL_CLASS_NODE) {
      return Promise.resolve([{ value: node.label, lang: "" }]);
    }
    let cache = byContext.get(ctx);
    if (cache === undefined) {
      cache = new Map();
      byContext.set(ctx, cache);
    }
    let labels = cache.get(node.uri);
    if (labels === undefined) {
      labels = Promise.resolve(ctx.store).then(async (store: Store) => {
        // A SELECT always answers select-shaped.
        const result = (await store.query(
          // The store's validation report sits in the union default graph;
          // its triples are never a class's labels.
          `SELECT ?label WHERE { <${node.uri}> <${RDFS_LABEL}> ?label . FILTER NOT EXISTS { GRAPH <${VALIDATION_GRAPH}> { <${node.uri}> <${RDFS_LABEL}> ?label } } }` as SPARQL<string>,
        )) as SelectResult;
        return result.termBindings.flatMap((row) => {
          const term = row.label;
          return term?.termType === "Literal"
            ? [{ value: term.value, lang: term.language ?? "" }]
            : [];
        });
      });
      cache.set(node.uri, labels);
    }
    return labels;
  };
}
