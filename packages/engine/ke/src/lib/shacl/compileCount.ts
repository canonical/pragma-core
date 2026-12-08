import type { CompileScope, Violation } from "./types.js";

/**
 * Compile a constraint on how many value nodes there are: one result per
 * focus node whose count fails `test`. With `filter`, only the value nodes
 * for which it holds are counted.
 *
 * The count runs in a subquery that projects the focus variable, so the
 * store evaluates it for the bound focus node; a node without values counts
 * zero.
 */
export default function compileCount(
  scope: CompileScope,
  test: (count: string) => string,
  filter?: (value: string) => string,
): Violation {
  const { pattern, variable } = scope.bindValueNodes();
  const count = scope.createVariable();
  const condition = filter ? ` FILTER(${filter(variable)})` : "";
  return {
    pattern: `{ SELECT ${scope.focus} (COUNT(DISTINCT ${variable}) AS ${count})
      WHERE { OPTIONAL { ${pattern}${condition} } } GROUP BY ${scope.focus} }
      FILTER(${test(count)})`,
  };
}
