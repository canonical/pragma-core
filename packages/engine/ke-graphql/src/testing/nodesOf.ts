/**
 * The nodes of a connection's edges, in edge order, as an execution result
 * holds them: what a test reads off a paged TBox list. Internal test support,
 * never shipped in dist.
 */
export default function nodesOf<T = Record<string, unknown>>(
  connection: unknown,
): T[] {
  return (connection as { edges: { node: T }[] }).edges.map(
    (edge) => edge.node,
  );
}
