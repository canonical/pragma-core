/**
 * The defaults and limits `serve` applies, in one named place.
 */

/** The address listened on when no hostname is passed: this machine only. */
export const DEFAULT_HOSTNAME = "127.0.0.1";

/** The port listened on when none is passed. */
export const DEFAULT_PORT = 5175;

/** The one path the server answers at. */
export const GRAPHQL_PATH = "/graphql";

/**
 * The largest request body read, in bytes. The engine's handler refuses a
 * query over 50,000 characters; this bounds what is read before it gets
 * there, variables included.
 */
export const MAX_BODY_BYTES = 1_048_576;

/** The longest query text accepted, in characters. */
export const MAX_QUERY_LENGTH = 50_000;

/**
 * The most fields one operation may select, fragments expanded. The engine
 * bounds nesting (depth 20) and page size (100); this bounds breadth, which
 * aliases otherwise multiply without limit. A documentation site's queries
 * select a few dozen fields, and the standard introspection query under 200.
 */
export const MAX_FIELDS = 2_000;

/**
 * The most values one request may resolve. Lists the schema does not page
 * (a class's subclasses, its properties) multiply a short query into
 * millions of values; past this the request is stopped with an error.
 */
export const MAX_RESOLVED_VALUES = 250_000;

/** The largest answer sent, in bytes; a larger one is replaced by an error. */
export const MAX_RESPONSE_BYTES = 16_777_216;

/** How long one request may take, from its first byte to its answer. */
export const REQUEST_TIMEOUT_MS = 10_000;

/** How long the client may take to send a request's headers. */
export const HEADERS_TIMEOUT_MS = 5_000;

/** How long an idle kept-alive connection stays open. */
export const KEEP_ALIVE_TIMEOUT_MS = 5_000;

/** The most connections open at once. */
export const MAX_CONNECTIONS = 64;

/** How many worker threads execute queries, each with its own store. */
export const WORKERS = 2;

/** The heap one worker thread may use before it is stopped, in megabytes. */
export const WORKER_MEMORY_MB = 1_024;

/** The most requests waiting for a worker before new ones are refused. */
export const MAX_QUEUED = 64;

/** How often the project's store pointer is looked at, to reload on a rebuild. */
export const RELOAD_POLL_MS = 1_000;

/** Host names that address this machine's loopback interface. */
export const LOOPBACK_HOSTS: readonly string[] = [
  "localhost",
  "127.0.0.1",
  "[::1]",
];
