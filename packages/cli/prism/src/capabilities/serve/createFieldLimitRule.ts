/**
 * A validation rule that bounds how many fields one operation selects.
 *
 * Depth and page size are bounded by the engine; breadth is not, and aliases
 * multiply it: a query can ask the same expensive field a thousand times
 * under a thousand names. This counts every field an operation would
 * resolve, named fragments expanded (each spread counted where it is used),
 * and refuses the operation past the limit.
 *
 * Each fragment's size is computed once and remembered, so the work is
 * linear in the document however its fragments fan out: re-expanding at
 * every spread lets a few hundred bytes cost billions of visits. Sizes are
 * capped just past the limit, so the arithmetic stays small too. A fragment
 * that spreads itself, directly or through others, would expand without end:
 * it counts as past the limit.
 */

import {
  type ASTVisitor,
  type FragmentDefinitionNode,
  GraphQLError,
  Kind,
  type SelectionSetNode,
  type ValidationContext,
} from "graphql";

/**
 * Create the rule for a limit.
 *
 * @param maxFields - The most fields one operation may select.
 * @returns The validation rule.
 */
export function createFieldLimitRule(
  maxFields: number,
): (context: ValidationContext) => ASTVisitor {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(definition.name.value, definition);
      }
    }

    const over = maxFields + 1;
    const sizes = new Map<string, number>();
    const inProgress = new Set<string>();

    const fragmentSize = (name: string): number => {
      const known = sizes.get(name);
      if (known !== undefined) return known;
      const fragment = fragments.get(name);
      if (!fragment) return 0;
      if (inProgress.has(name)) return over;
      inProgress.add(name);
      const size = count(fragment.selectionSet);
      inProgress.delete(name);
      sizes.set(name, size);
      return size;
    };

    const count = (selectionSet: SelectionSetNode): number => {
      let total = 0;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          total += 1;
          if (selection.selectionSet) total += count(selection.selectionSet);
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          total += count(selection.selectionSet);
        } else {
          total += fragmentSize(selection.name.value);
        }
        if (total > maxFields) return over;
      }
      return total;
    };

    return {
      OperationDefinition(node) {
        if (count(node.selectionSet) > maxFields) {
          context.reportError(
            new GraphQLError(
              `The operation selects more than ${maxFields} fields.`,
              { nodes: [node] },
            ),
          );
        }
      },
    };
  };
}
