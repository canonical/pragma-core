// =============================================================================
// Query-depth validation rule. graphql-js ships no depth limit, so a schema
// with cyclic types (work → authors → works → authors → …) accepts arbitrarily
// nested operations. This rule rejects any operation whose selection-set
// nesting exceeds maxDepth, resolving named fragment spreads (with a cycle
// guard) and inline fragments — neither of which adds a level of its own.
// =============================================================================

import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationContext,
} from "graphql";

/**
 * Create a validation rule that fails any operation nested deeper than
 * `maxDepth` selection sets. A leaf field is depth 1; `{ a { b } }` is depth
 * 2. Fragment spreads and inline fragments are transparent to the count.
 */
export default function createDepthLimitRule(
  maxDepth: number,
): (context: ValidationContext) => ASTVisitor {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const def of context.getDocument().definitions) {
      if (def.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(def.name.value, def);
      }
    }

    // Each named fragment's depth is computed once and remembered, so the
    // work is linear in the document's size however often a fragment is
    // spread: re-expanding a fragment at every spread lets a few hundred bytes
    // of fan-out (ten spreads of the next fragment, nine fragments deep) cost
    // ten to the ninth expansions. A fragment met again while its own depth
    // is still being computed is a cycle, which graphql-js's
    // NoFragmentCyclesRule reports; it counts as nothing here.
    const memo = new Map<string, number>();
    const inProgress = new Set<string>();

    const fragmentDepth = (name: string): number => {
      const known = memo.get(name);
      if (known !== undefined) return known;
      const fragment = fragments.get(name);
      if (!fragment || inProgress.has(name)) return 0;
      inProgress.add(name);
      const depth = depthOf(fragment.selectionSet);
      inProgress.delete(name);
      memo.set(name, depth);
      return depth;
    };

    const depthOf = (selectionSet: SelectionSetNode | undefined): number => {
      if (!selectionSet) {
        return 0;
      }
      let deepest = 0;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          deepest = Math.max(deepest, 1 + depthOf(selection.selectionSet));
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          // Inline fragments do not add a level — their selections sit at the
          // current depth.
          deepest = Math.max(deepest, depthOf(selection.selectionSet));
        } else {
          deepest = Math.max(deepest, fragmentDepth(selection.name.value));
        }
      }
      return deepest;
    };

    return {
      OperationDefinition(node) {
        const depth = depthOf(node.selectionSet);
        if (depth > maxDepth) {
          context.reportError(
            new GraphQLError(
              `Query exceeds maximum depth of ${maxDepth} (depth ${depth})`,
              { nodes: [node] },
            ),
          );
        }
      },
    };
  };
}
