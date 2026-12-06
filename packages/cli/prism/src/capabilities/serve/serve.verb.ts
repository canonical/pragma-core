/**
 * The `serve` verb spec (noun `serve`, self-verb).
 *
 * Serves the project's graph over GraphQL, at `/graphql`, for a site to read:
 * the same store and schema every other read is answered from. It is a long
 * process people start from a terminal or from a site's `dev` script, so it
 * is withheld from MCP. It declares no store: the dispatcher would boot one
 * on this thread, and queries run in worker threads that open the pack
 * themselves. A project whose store is not built still exits with the
 * store-unavailable code and the `sources update` recovery before anything
 * listens. `run` lazily imports the server, so building the tree pulls
 * neither the engine nor `node:http`.
 */

import { BIN_NAME } from "../../constants.js";
import { asVerb } from "../../kernel/spec/asVerb.js";
import type { CapabilityModule, VerbSpec } from "../../kernel/spec/index.js";
import { DEFAULT_HOSTNAME, DEFAULT_PORT, GRAPHQL_PATH } from "./constants.js";
import { serveFormatters } from "./serve.render.js";
import type { ServeData } from "./types.js";

const serveVerb: VerbSpec<Record<string, unknown>, ServeData> = {
  path: ["serve"],
  summary: "Serve the graph over GraphQL for a site to read.",
  doc: `Answers GraphQL queries over HTTP at ${GRAPHQL_PATH}, from the same pack every read uses, until it is stopped with Ctrl-C or a termination signal, and serves a rebuilt store once a sources update points the project at it. It listens on ${DEFAULT_HOSTNAME}, port ${DEFAULT_PORT}, unless told otherwise; the address 0.0.0.0 listens on every interface, with a warning, and requests must still address one of its allowed host names. It takes queries only, as a POST with content-type application/json, and refuses mutations and subscriptions. A browser page on another origin may read the answers only when that origin is named, exactly; there is no wildcard. Each query runs in a worker thread with a time, memory and size limit. It prints one line with the address once it listens, and nothing per request. Introspection is on, and nothing is loaded from the network: there is no query explorer.`,
  useWhen: "when a site or another program needs the graph over GraphQL",
  params: [
    {
      kind: "string",
      name: "hostname",
      doc: `The address to listen on (default ${DEFAULT_HOSTNAME}; 0.0.0.0 for every interface).`,
      default: DEFAULT_HOSTNAME,
    },
    {
      kind: "number",
      name: "port",
      doc: `The port to listen on (default ${DEFAULT_PORT}; 0 picks a free one).`,
      default: DEFAULT_PORT,
    },
    {
      kind: "string",
      name: "cors",
      doc: "An origin whose pages may read the answers, such as http://localhost:5173; repeat for more.",
      repeatable: true,
    },
    {
      kind: "string",
      name: "allowHost",
      doc: "A host name clients use to reach this server, beyond this machine's own names, such as docs.internal; repeat for more.",
      repeatable: true,
    },
  ],
  output: { formatters: serveFormatters },
  examples: [
    { cmd: `${BIN_NAME} serve` },
    {
      cmd: `${BIN_NAME} serve --port 4000 --cors http://localhost:5173`,
      note: "for a site's dev server on another port",
    },
    {
      cmd: `${BIN_NAME} serve --hostname 0.0.0.0`,
      note: "every interface, for a container",
    },
  ],
  capability: {
    needsStore: false,
    mutates: false,
    mcp: {
      expose: false,
      reason: "a long-running HTTP server, started from a terminal",
    },
  },
  run: (params, runtime) =>
    import("./runServe.js").then((m) => m.runServe(params, runtime)),
};

/** The `serve` capability module. */
export const serveModule: CapabilityModule = {
  name: "serve",
  verbs: [asVerb(serveVerb)],
};
