/**
 * A validation rule that refuses every operation but a query.
 *
 * The server reads a graph and never changes it, so a mutation or a
 * subscription is refused by name, before anything executes, rather than
 * with whatever the schema happens to say about a root type it lacks.
 */

import { type ASTVisitor, GraphQLError, type ValidationContext } from "graphql";

/**
 * Refuse any `mutation` or `subscription` operation in the document.
 *
 * @param context - The graphql-js validation context.
 * @returns The visitor that reports each refused operation.
 */
export function refuseNonQueries(context: ValidationContext): ASTVisitor {
  return {
    OperationDefinition(node) {
      if (node.operation !== "query") {
        context.reportError(
          new GraphQLError(
            `This server answers queries only; ${node.operation} operations are refused.`,
            { nodes: [node] },
          ),
        );
      }
    },
  };
}
