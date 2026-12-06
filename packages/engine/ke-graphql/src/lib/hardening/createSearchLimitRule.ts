import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationContext,
} from "graphql";

/** The root field the rule counts. */
const SEARCH_FIELD = "search";

/**
 * Create a validation rule that fails any query selecting the root `search`
 * field more than `maxSearches` times. One search reads every instance's
 * label and description in the store, so aliases
 * (`{ a: search(…) b: search(…) }`) would otherwise multiply that cost
 * without bound. Selections are counted as written, through inline fragments
 * and named fragment spreads, each spread counting its fragment again;
 * `@skip` and `@include` are not read, so a skipped selection still counts.
 *
 * Each named fragment's count is computed once and remembered, so the work is
 * linear in the document however its fragments fan out. A fragment met again
 * while its own count is being computed is a cycle, which graphql-js's
 * NoFragmentCyclesRule reports; it counts as nothing here.
 */
export default function createSearchLimitRule(
  maxSearches: number,
): (context: ValidationContext) => ASTVisitor {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const def of context.getDocument().definitions) {
      if (def.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(def.name.value, def);
      }
    }
    const memo = new Map<string, number>();
    const inProgress = new Set<string>();

    const countFragment = (name: string): number => {
      const known = memo.get(name);
      if (known !== undefined) return known;
      const fragment = fragments.get(name);
      if (!fragment || inProgress.has(name)) return 0;
      inProgress.add(name);
      const count = countIn(fragment.selectionSet);
      inProgress.delete(name);
      memo.set(name, count);
      return count;
    };

    const countIn = (selectionSet: SelectionSetNode): number => {
      let count = 0;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          count += selection.name.value === SEARCH_FIELD ? 1 : 0;
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          count += countIn(selection.selectionSet);
        } else {
          count += countFragment(selection.name.value);
        }
      }
      return count;
    };

    return {
      OperationDefinition(node) {
        if (node.operation !== "query") {
          return;
        }
        const count = countIn(node.selectionSet);
        if (count > maxSearches) {
          context.reportError(
            new GraphQLError(
              `Query selects search ${count} times; at most ${maxSearches} allowed`,
              { nodes: [node] },
            ),
          );
        }
      },
    };
  };
}
