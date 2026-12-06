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

/** The policy the listening thread applies to every request. */
export interface ServePolicy {
  /** The one path the server answers at. */
  readonly path: string;
  /** Origins a browser may read answers from, matched exactly. */
  readonly origins: readonly string[];
  /**
   * Host names a request may address: this machine's loopback names, the
   * address listened on, and every name allowed by hand. A page whose own
   * name merely resolves to this machine is refused.
   */
  readonly hosts: readonly string[];
  /** How long one request may take, from its first byte to its answer. */
  readonly timeoutMs: number;
}

/**
 * One GraphQL request as it crosses to the thread that executes it: plain
 * data, since a worker thread receives a copy of what it is sent.
 */
export interface ServeRequest {
  /** The request body, JSON text already checked to hold a query. */
  readonly body: string;
}

/** One answer as it crosses back. */
export interface ServeResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** How a request reaches the thread that executes it. */
export type ServeExecute = (
  request: ServeRequest,
  timeoutMs: number,
) => Promise<ServeResponse>;
