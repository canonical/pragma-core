/**
 * Execute one checked GraphQL request against a schema: the thread-side half
 * of `serve`, run inside each worker thread.
 *
 * It is the engine's `createGraphQLHandler` with every option set explicitly
 * (nothing left to `NODE_ENV`): query length 50,000 characters, nesting depth
 * 20, connection pages of at most 100, IRI guard, internal errors masked,
 * introspection on, no query explorer (the engine's loads scripts from a
 * CDN). Added here: queries only, at most {@link MAX_FIELDS} fields per
 * operation, at most {@link MAX_RESOLVED_VALUES} values resolved, and an
 * answer of at most {@link MAX_RESPONSE_BYTES}.
 *
 * The cheap bounds run first, alone: fragment cycles, depth and the field
 * count, each linear in the document. graphql-js runs every validation rule
 * in one pass, and some of its own rules (overlapping fields) do work that
 * grows with how fragments fan out; a document that fails a cheap bound is
 * refused before they see it.
 */

import {
  type CompilerContext,
  createDepthLimitRule,
  DEFAULT_MAX_QUERY_DEPTH,
} from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";
import {
  type DocumentNode,
  type GraphQLSchema,
  NoFragmentCyclesRule,
  parse,
  validate,
} from "graphql";
import {
  MAX_FIELDS,
  MAX_QUERY_LENGTH,
  MAX_RESOLVED_VALUES,
  MAX_RESPONSE_BYTES,
} from "./constants.js";
import { createFieldLimitRule } from "./createFieldLimitRule.js";
import { limitResolvedValues } from "./limitResolvedValues.js";
import { refuseNonQueries } from "./refuseNonQueries.js";
import type { ServeRequest, ServeResponse } from "./types.js";

/** The limits an executor applies; the defaults are the constants. */
export interface ExecutorLimits {
  readonly maxResolvedValues?: number;
  readonly maxResponseBytes?: number;
}

/** A JSON answer carrying one GraphQL-shaped error. */
const errorAnswer = (status: number, message: string): ServeResponse => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ errors: [{ message }] }),
});

/**
 * Create the executor for a schema. Wraps the schema's resolvers to count
 * values (once: the schema must belong to this thread).
 *
 * @param schema - The executable schema to answer from.
 * @param context - A fresh execution context per request.
 * @param limits - Lower limits, for tests.
 * @returns `(request) => answer`. A request past its value budget is
 *   answered with that one error, never a partial result.
 */
export function createExecutor(
  schema: GraphQLSchema,
  context: () => CompilerContext,
  limits: ExecutorLimits = {},
): (request: ServeRequest) => Promise<ServeResponse> {
  const maxResponseBytes = limits.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  const limit = limitResolvedValues(
    schema,
    limits.maxResolvedValues ?? MAX_RESOLVED_VALUES,
  );
  const contextOf = new WeakMap<Request, object>();
  const cheapRules = [
    NoFragmentCyclesRule,
    createDepthLimitRule(DEFAULT_MAX_QUERY_DEPTH),
    createFieldLimitRule(MAX_FIELDS),
  ];

  /**
   * The cheap bounds' errors, or none. A query over the engine's length limit,
   * or one that does not parse, is left to the engine to refuse.
   */
  const cheapProblems = (body: string): readonly { message: string }[] => {
    const query = (JSON.parse(body) as { query: string }).query;
    if (query.length > MAX_QUERY_LENGTH) return [];
    let document: DocumentNode;
    try {
      document = parse(query);
    } catch {
      return [];
    }
    return validate(schema, document, cheapRules).map((error) => ({
      message: error.message,
    }));
  };
  const handler = createGraphQLHandler(schema, {
    maxQueryLength: MAX_QUERY_LENGTH,
    context: (request) => {
      const value = context();
      limit.track(value);
      contextOf.set(request, value);
      return value;
    },
    graphiql: false,
    cors: false,
    introspection: true,
    maskErrors: true,
    hideFieldSuggestions: false,
    incremental: false,
    validationRules: [refuseNonQueries, createFieldLimitRule(MAX_FIELDS)],
  });

  return async (served) => {
    const problems = cheapProblems(served.body);
    if (problems.length > 0) {
      return {
        status: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ errors: problems }),
      };
    }
    const request = new Request("http://serve.invalid/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: served.body,
    });
    const response = await handler(request);
    const body = await response.text();
    const context = contextOf.get(request);
    if (context !== undefined && limit.exceeded(context)) {
      return errorAnswer(
        400,
        `The query resolves more than ${limits.maxResolvedValues ?? MAX_RESOLVED_VALUES} values; ask for fewer.`,
      );
    }
    if (Buffer.byteLength(body) > maxResponseBytes) {
      return errorAnswer(
        400,
        `The answer is larger than ${maxResponseBytes} bytes; ask for less.`,
      );
    }
    return {
      status: response.status,
      headers: { "Content-Type": "application/json" },
      body,
    };
  };
}
