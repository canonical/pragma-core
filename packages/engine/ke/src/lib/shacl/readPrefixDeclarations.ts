import type { Term } from "../types.js";
import { OWL_IMPORTS, OWL_VERSION_IRI, SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import type { GraphIndex } from "./types.js";

/**
 * Read the prefix declarations (`sh:declare`) of the given nodes and of the
 * graphs they import through `owl:imports`, where a node may also be named
 * by its `owl:versionIRI`. Returns `[prefix, namespace]` pairs.
 */
export default function readPrefixDeclarations(
  graph: GraphIndex,
  nodes: Term[],
): Array<[string, string]> {
  const declarations: Array<[string, string]> = [];
  const seen = new Set<string>();
  const pending = [...nodes];
  for (let node = pending.pop(); node; node = pending.pop()) {
    const key = formatTerm(node);
    if (seen.has(key)) continue;
    seen.add(key);
    pending.push(...graph.findSubjects(OWL_VERSION_IRI, node));
    pending.push(...graph.findObjects(node, OWL_IMPORTS));
    for (const declaration of graph.findObjects(node, `${SH}declare`)) {
      const [prefix] = graph.findObjects(declaration, `${SH}prefix`);
      const [namespace] = graph.findObjects(declaration, `${SH}namespace`);
      if (prefix && namespace)
        declarations.push([prefix.value, namespace.value]);
    }
  }
  return declarations;
}
