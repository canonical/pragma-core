/**
 * A validation rule that bounds how many fields one operation selects.
 *
 * Depth and page size are bounded by the engine; breadth is not, and aliases
 * multiply it: a query can ask the same expensive field a thousand times
 * under a thousand names. This counts every field an operation would
 * resolve, named fragments expanded (each spread counted where it is used,
 * a fragment that spreads itself counted once), and refuses the operation
 * past the limit.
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

    const count = (
      selectionSet: SelectionSetNode,
      visiting: ReadonlySet<string>,
    ): number => {
      let total = 0;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          total += 1;
          if (selection.selectionSet) {
            total += count(selection.selectionSet, visiting);
          }
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          total += count(selection.selectionSet, visiting);
        } else {
          const name = selection.name.value;
          const fragment = fragments.get(name);
          if (fragment && !visiting.has(name)) {
            total += count(fragment.selectionSet, new Set([...visiting, name]));
          }
        }
        if (total > maxFields) return total;
      }
      return total;
    };

    return {
      OperationDefinition(node) {
        if (count(node.selectionSet, new Set()) > maxFields) {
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
