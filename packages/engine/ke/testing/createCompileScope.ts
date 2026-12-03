import type { CompileScope, ShapeModel } from "../src/lib/shacl/types.js";

/**
 * A compile scope for one node shape with focus `?f`, whose value nodes
 * are the placeholder pattern `VALUES` binding `?value`, to test the
 * compile helpers on their own. Only `createVariable`, `bindValueNodes` and
 * `formatTerm` are
 * provided.
 */
export default function createCompileScope(): CompileScope {
  let count = 0;
  const shape: ShapeModel = {
    key: "<http://example.org/s>",
    term: { termType: "NamedNode", value: "http://example.org/s" },
    targets: [],
    constraints: [],
    properties: [],
    conditions: [],
    deactivated: false,
    values: [],
    defaults: [],
  };
  return {
    focus: "?f",
    shape,
    createVariable: () => `?v${++count}`,
    bindValueNodes: () => ({ pattern: "VALUES", variable: "?value" }),
    formatTerm: (term) =>
      term.termType === "BlankNode" ? undefined : `<${term.value}>`,
  } as CompileScope;
}
