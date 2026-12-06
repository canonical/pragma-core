/**
 * The nodes of a connection as an execution result holds it, in edge order:
 * what a test reads off a paged TBox list.
 *
 * Internal test support only: excluded from the build, never shipped in dist.
 *
 * @module testing/nodesOf
 */

/** The nodes of `connection`'s edges, in order. */
export function nodesOf<T = Record<string, unknown>>(connection: unknown): T[] {
  return (connection as { edges: { node: T }[] }).edges.map(
    (edge) => edge.node,
  );
}
