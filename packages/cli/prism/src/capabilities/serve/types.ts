/**
 * Data shapes for `serve`.
 */

/** What `serve` reports: the address it answers at, and whether it has stopped. */
export interface ServeData {
  /** The GraphQL endpoint, `http://<hostname>:<port>/graphql`. */
  readonly url: string;
  /** `ready` once it listens; `stopped` after a signal closed it. */
  readonly state: "ready" | "stopped";
}

/** The policy one server applies to every request. */
export interface ServePolicy {
  /** The one path the server answers at. */
  readonly path: string;
  /** Origins a browser may read answers from, matched exactly. */
  readonly origins: readonly string[];
  /**
   * Host names a request may address, or `undefined` for any. Set when the
   * server listens on a loopback address, so a page whose own name resolves
   * to this machine cannot read the graph.
   */
  readonly hosts: readonly string[] | undefined;
  /** How long one request may take before it is answered with an error. */
  readonly timeoutMs: number;
}
