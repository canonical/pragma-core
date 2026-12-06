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

/**
 * The most fields one operation may select, fragments expanded. The engine
 * bounds nesting (depth 20) and page size (100); this bounds breadth, which
 * aliases otherwise multiply without limit. A documentation site's queries
 * select a few dozen fields, and the standard introspection query under 200.
 */
export const MAX_FIELDS = 2_000;

/** How long one request may take before it is answered with an error. */
export const REQUEST_TIMEOUT_MS = 10_000;

/** Host names that address this machine's loopback interface. */
export const LOOPBACK_HOSTS: readonly string[] = [
  "localhost",
  "127.0.0.1",
  "[::1]",
];
