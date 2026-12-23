import type { CompileScope, Violation } from "./types.js";

/**
 * Compile a constraint that judges each value node on its own: one result
 * per value node for which `filter` holds, with the value node as value.
 */
export default function compileValueFilter(
  scope: CompileScope,
  filter: (value: string) => string,
): Violation {
  const { pattern, variable } = scope.bindValueNodes();
  return { pattern: `${pattern} FILTER(${filter(variable)})`, value: variable };
}
