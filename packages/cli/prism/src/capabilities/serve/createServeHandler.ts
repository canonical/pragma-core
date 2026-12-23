/**
 * The policy `serve` applies to a request before any query runs, on the
 * thread that listens: which host names, path, methods and origins it
 * answers, and the shape of the request body.
 *
 * A page on any web site can make a browser send a "simple" request to
 * localhost: a GET, or a POST whose content type is plain text or a form.
 * So queries are taken only as a POST with `content-type: application/json`,
 * which a page on another origin cannot send without a preflight, and the
 * preflight is answered only for the origins named with `--cors`. A request
 * addressed to a host name this server does not answer to (a page whose own
 * name resolves to this machine) is refused before anything else.
 *
 * The query itself runs elsewhere, through `execute` (a pool of worker
 * threads, in the command), which bounds its time and memory.
 */

import type { ServeExecute, ServePolicy, ServeRequest } from "./types.js";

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
  request: Request,
  origins: readonly string[],
): Record<string, string> {
  const origin = request.headers.get("origin");
  if (origin === null || !origins.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    // A page served from a public address asks before reaching a private
    // one; the answer is yes only for the origins named.
    ...(request.headers.get("access-control-request-private-network") === "true"
      ? { "Access-Control-Allow-Private-Network": "true" }
      : {}),
  };
}

/** Whether a request's Host header names one of the allowed host names. */
function hostAllowed(host: string | null, hosts: readonly string[]): boolean {
  if (host === null) return false;
  try {
    return hosts.includes(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

/** Whether the request says its body is JSON. */
function isJson(request: Request): boolean {
  const type = request.headers.get("content-type") ?? "";
  return type.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/**
 * Check that a body is a GraphQL request: a JSON object whose `query` is a
 * string, with `variables` an object and `operationName` a string when
 * present. Returns why not, or `undefined` when it is one.
 */
export function bodyProblem(body: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return "The body is not JSON.";
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return "The body is not a JSON object.";
  }
  const { query, variables, operationName } = parsed as Record<string, unknown>;
  if (typeof query !== "string") return "The body has no query string.";
  if (
    variables !== undefined &&
    variables !== null &&
    (typeof variables !== "object" || Array.isArray(variables))
  ) {
    return "The variables are not a JSON object.";
  }
  if (
    operationName !== undefined &&
    operationName !== null &&
    typeof operationName !== "string"
  ) {
    return "The operation name is not a string.";
  }
  return undefined;
}

/**
 * Create the handler for a policy.
 *
 * @param execute - How a checked request reaches the thread that runs it.
 * @param policy - The path, origins, host names and time limit to apply.
 * @returns A `(Request, startedAt?) => Promise<Response>` that never
 *   rejects; `startedAt` is when the request's first byte arrived, so the
 *   time spent receiving it counts against the limit.
 */
export function createServeHandler(
  execute: ServeExecute,
  policy: ServePolicy,
): (request: Request, startedAt?: number) => Promise<Response> {
  return async (request, startedAt = Date.now()) => {
    const cors = { ...corsHeaders(request, policy.origins), Vary: "Origin" };
    if (!hostAllowed(request.headers.get("host"), policy.hosts)) {
      return errorResponse(421, "This server answers its own host names only.");
    }
    if (new URL(request.url).pathname !== policy.path) {
      return errorResponse(404, `This server answers at ${policy.path} only.`);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "POST") {
      return errorResponse(
        405,
        "Send the query as a POST with content-type application/json.",
        { Allow: "POST, OPTIONS", ...cors },
      );
    }
    if (!isJson(request)) {
      return errorResponse(
        415,
        "Send the query with content-type application/json.",
        cors,
      );
    }

    try {
      const body = await request.text();
      const problem = bodyProblem(body);
      if (problem !== undefined) return errorResponse(400, problem, cors);
      const checked: ServeRequest = { body };
      const remaining = Math.max(
        0,
        policy.timeoutMs - (Date.now() - startedAt),
      );
      const answer = await execute(checked, remaining);
      return new Response(answer.body, {
        status: answer.status,
        headers: { ...answer.headers, ...cors },
      });
    } catch {
      return errorResponse(500, "Internal server error", cors);
    }
  };
}
