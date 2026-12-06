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
 * Create a validation rule that fails any operation selecting the root
 * `search` field more than `maxSearches` times. One search reads every
 * instance's label and description in the store, so aliases
 * (`{ a: search(…) b: search(…) }`) would otherwise multiply that cost
 * without bound. Selections are counted as written, through named fragment
 * spreads (with a cycle guard) and inline fragments; `@skip` and `@include`
 * are not read, so a skipped selection still counts.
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

    const countIn = (
      selectionSet: SelectionSetNode,
      seenFragments: ReadonlySet<string>,
    ): number => {
      let count = 0;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          count += selection.name.value === SEARCH_FIELD ? 1 : 0;
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          count += countIn(selection.selectionSet, seenFragments);
        } else {
          const name = selection.name.value;
          const fragment = fragments.get(name);
          if (fragment !== undefined && !seenFragments.has(name)) {
            count += countIn(
              fragment.selectionSet,
              new Set([...seenFragments, name]),
            );
          }
        }
      }
      return count;
    };

    return {
      OperationDefinition(node) {
        if (node.operation !== "query") {
          return;
        }
        const count = countIn(node.selectionSet, new Set());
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
