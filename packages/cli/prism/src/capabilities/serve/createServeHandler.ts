/**
 * The request handler `serve` runs: the engine's GraphQL handler, with the
 * policy a local graph server needs around it.
 *
 * The engine's `createGraphQLHandler` already parses GraphQL over HTTP, limits
 * query length (50,000 characters) and nesting (depth 20), clamps connection
 * pages (at most 100), masks internal errors and refuses unsafe IRIs. Its
 * defaults change with `NODE_ENV`, so every option is set here and none is
 * left to the environment. Around it this module adds what the engine does
 * not offer: one path, queries only, a bound on fields per operation, origins
 * matched exactly, host names checked on a loopback server, a deadline per
 * request, and a last catch so no request can reach the process.
 *
 * The query explorer the engine can serve on GET loads its scripts from a
 * public CDN, so it is turned off: the server loads nothing from the network.
 */

import type { CompilerContext } from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";
import type { GraphQLSchema } from "graphql";
import { MAX_FIELDS } from "./constants.js";
import { createFieldLimitRule } from "./createFieldLimitRule.js";
import { refuseNonQueries } from "./refuseNonQueries.js";
import type { ServePolicy } from "./types.js";

/** A JSON answer carrying one GraphQL-shaped error. */
function errorResponse(
  status: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ errors: [{ message }] }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** The CORS headers for an origin the policy names, else none. */
function corsHeaders(
  origin: string | null,
  origins: readonly string[],
): Record<string, string> {
  if (origin === null || !origins.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
  };
}

/** Whether a request's Host header names one of the allowed host names. */
function hostAllowed(
  host: string | null,
  hosts: readonly string[] | undefined,
): boolean {
  if (hosts === undefined) return true;
  if (host === null) return false;
  try {
    return hosts.includes(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** Resolve to `undefined` after `ms`, unless cleared first. */
function deadline(ms: number): { promise: Promise<undefined>; clear(): void } {
  let clear = (): void => undefined;
  const promise = new Promise<undefined>((resolve) => {
    const handle = setTimeout(resolve, ms);
    clear = () => clearTimeout(handle);
  });
  return { promise, clear: () => clear() };
}

/**
 * Create the handler for a compiled schema and a policy.
 *
 * @param schema - The executable schema to answer from.
 * @param context - A fresh execution context per request.
 * @param policy - The path, origins, host names and deadline to apply.
 * @returns A `(Request) => Promise<Response>` that never rejects.
 */
export function createServeHandler(
  schema: GraphQLSchema,
  context: () => CompilerContext,
  policy: ServePolicy,
): (request: Request) => Promise<Response> {
  const graphql = createGraphQLHandler(schema, {
    context,
    graphiql: false,
    cors: false,
    introspection: true,
    maskErrors: true,
    hideFieldSuggestions: false,
    incremental: false,
    validationRules: [refuseNonQueries, createFieldLimitRule(MAX_FIELDS)],
  });

  return async (request) => {
    const cors = corsHeaders(request.headers.get("origin"), policy.origins);
    const vary = { Vary: "Origin" };
    if (!hostAllowed(request.headers.get("host"), policy.hosts)) {
      return errorResponse(421, "This server answers its own host names only.");
    }
    if (new URL(request.url).pathname !== policy.path) {
      return errorResponse(404, `This server answers at ${policy.path} only.`);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, ...vary } });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return errorResponse(405, "Use GET or POST.", {
        Allow: "GET, POST, OPTIONS",
      });
    }

    const timer = deadline(policy.timeoutMs);
    const answer = graphql(request);
    // A query past its deadline keeps running; if it later fails, that
    // failure has nobody left to answer and must not surface as unhandled.
    answer.catch(() => undefined);
    try {
      const response = await Promise.race([answer, timer.promise]);
      if (response === undefined) {
        return errorResponse(
          503,
          `The query did not finish within ${policy.timeoutMs / 1000} seconds.`,
          { ...cors, ...vary },
        );
      }
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries({ ...cors, ...vary })) {
        headers.set(name, value);
      }
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return errorResponse(500, "Internal server error", { ...cors, ...vary });
    } finally {
      timer.clear();
    }
  };
}
