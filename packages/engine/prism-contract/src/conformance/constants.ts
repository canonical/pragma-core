/**
 * The selection every paged operation of the checks makes of its connection.
 * A connection whose nodes have no `uri` aliases its key as `uri`.
 */
export const PAGE_SELECTION =
  "edges { cursor node { uri } } pageInfo { hasNextPage endCursor }";
