// =============================================================================
// Incremental delivery support, graphql v17.
//
// - executeLocal: graphql() for plain documents, experimentalExecuteIncrementally
//   when the document uses @defer/@stream
// - mergeIncremental: drain-and-merge fallback — folds every increment into
//   one complete result (used by the handler for non-multipart clients and by
//   Path B static extraction)
// =============================================================================

import {
  type DocumentNode,
  type ExecutionResult,
  execute,
  experimentalExecuteIncrementally,
  type GraphQLSchema,
  parse,
  validate,
} from "graphql";
import { readsStoreData, refusalError, storeRefusal } from "../gate/index.js";
import type { CompilerContext } from "../shared/index.js";
import type {
  IncrementalResults,
  LocalExecutionResult,
  PendingEntry,
} from "./types.js";

/** Distinguish an incremental result stream from a plain ExecutionResult. */
export const isIncrementalResults = (
  result: LocalExecutionResult,
): result is IncrementalResults =>
  "initialResult" in result && "subsequentResults" in result;

/** Arguments for executeLocal: schema, source text, variables, and context. */
export interface ExecuteLocalArgs {
  schema: GraphQLSchema;
  source: string;
  /**
   * Pre-parsed document. When provided (e.g. the HTTP handler's cached,
   * already-validated document), executeLocal skips its own parse — avoiding
   * a second parse of the same query text on the warm request path.
   */
  document?: DocumentNode;
  variableValues?: Record<string, unknown> | null;
  contextValue: CompilerContext;
  operationName?: string | null;
  /**
   * Cancels the execution. The result does not keep the signal:
   * `adaptToRelayPayloads` and `mergeIncremental` refuse a stream that was
   * cut short without it, and the adapter takes the same signal to yield no
   * payload once it aborts. `executeLocal` documents how an aborted call
   * settles.
   */
  abortSignal?: AbortSignal;
}

const usesIncrementalDirectives = (source: string): boolean =>
  source.includes("@defer") || source.includes("@stream");

// graphql v17's execute() throws on any schema that carries the @defer or
// @stream directives — even for operations that use neither. Schemas compiled
// with `incremental: true` must therefore always go through the experimental
// executor (which still returns a plain ExecutionResult for plain operations).
const schemaCarriesIncrementalDirectives = (schema: GraphQLSchema): boolean =>
  schema.getDirective("defer") !== undefined ||
  schema.getDirective("stream") !== undefined;

/**
 * Execute a query in-process (SSR prefetch, tests, scripts — no HTTP, no
 * serialization). Documents using @defer/@stream go through the incremental
 * executor and return an IncrementalResults stream; everything else returns
 * a plain ExecutionResult. Syntax errors, and a document the schema does not
 * validate, come back as an errors-only result, matching graphql(); a
 * `document` passed in is taken as already validated (the HTTP handler's).
 * A store that enforces its shapes and is refused is answered
 * with one STORE_NOT_CONFORMING error and no data (the schema's resolvers
 * refuse too, for any other executor).
 *
 * An incremental result has the operation it answers as its `operation`
 * member: the schema, the document, the variables and the operation name, not
 * the context. `adaptToRelayPayloads` reads it.
 *
 * `abortSignal` cancels the execution and nothing before it. The signal is
 * handed to graphql's executor and kept nowhere: the result does not know it.
 * `adaptToRelayPayloads` and `mergeIncremental` refuse a stream that was cut
 * short without it; a caller gives the adapter the same signal to have no
 * payload yielded once it aborts. How an aborted call settles depends on when
 * the signal aborts, so a caller tests `signal.aborted`, not the error class:
 *
 * - already aborted when graphql starts: the promise rejects with
 *   `signal.reason`, and no loader is called;
 * - while graphql executes: the promise rejects with graphql's
 *   `AbortedGraphQLExecutionError`, whose `cause` is `signal.reason`. Loader
 *   calls that graphql had already reached may still follow and read the
 *   store;
 * - after the initial result of a deferred operation: graphql ends the
 *   stream. A `subsequentResults.next()` that is waiting, or that is called
 *   at once, rejects with `signal.reason`; one called later resolves as done,
 *   with no payload whose `hasNext` is false before it. Every complete stream
 *   ends with such a payload, so a caller that reads the stream itself takes
 *   one that ends without it as cut short. A stream nobody reads rejects
 *   nothing;
 * - after the last payload: nothing happens.
 *
 * What runs before graphql's executor is not cancelled: a document that
 * fails to parse or to validate, and a refused store, answer their errors
 * result even when the signal is already aborted, and the wait for a lazy
 * `Promise<Store>` lasts until that promise settles. Over a store that
 * enforces its shapes the result is drained here, so an abort while the
 * deferred payloads are produced rejects this promise with `signal.reason`.
 *
 * @note Impure — resolvers read the store through the context's loaders
 * while the operation executes.
 */
export const executeLocal = async (
  args: ExecuteLocalArgs,
): Promise<LocalExecutionResult> => {
  let document: DocumentNode;
  if (args.document) {
    document = args.document;
  } else {
    try {
      document = parse(args.source);
    } catch (error) {
      return {
        errors: [
          // graphql() would produce the same shape for a syntax error.
          error,
        ],
      } as ExecutionResult;
    }
    const invalid = validate(args.schema, document);
    if (invalid.length > 0) {
      return { errors: invalid };
    }
  }
  const operation = {
    schema: args.schema,
    document,
    variableValues: args.variableValues ?? undefined,
    operationName: args.operationName ?? undefined,
  };
  const executionArgs = {
    ...operation,
    contextValue: args.contextValue,
    abortSignal: args.abortSignal,
  };
  const run = async (): Promise<LocalExecutionResult> => {
    if (
      !usesIncrementalDirectives(args.source) &&
      !schemaCarriesIncrementalDirectives(args.schema)
    ) {
      return execute(executionArgs);
    }
    const executed = await experimentalExecuteIncrementally(executionArgs);
    return "initialResult" in executed ? { ...executed, operation } : executed;
  };
  // An operation that reads no data runs as it is, without waiting for a
  // lazy store: what it reads is the report or the compiled definitions.
  if (!readsStoreData(args.schema, document)) {
    return run();
  }
  // A store that enforces its shapes is served only while it conforms:
  // otherwise the operation answers one error and no data. An answer over
  // such a store is whole or refused, so the result is drained and @defer
  // and @stream payloads arrive together. A context with no store (a
  // custom schema) has nothing to gate.
  const store = await args.contextValue?.store;
  if (store?.validationMode !== "enforce") {
    return run();
  }
  const refusal = storeRefusal(store);
  if (refusal) {
    return { errors: [refusalError(refusal, args.schema)] };
  }
  const executed = await run();
  if (!isIncrementalResults(executed)) {
    return executed;
  }
  try {
    return await mergeIncremental(executed);
  } catch (error) {
    // The merge refuses a stream that the abort ended with an error of its
    // own: the caller that aborted is answered the reason it gave.
    args.abortSignal?.throwIfAborted();
    throw error;
  }
};

const setAtPath = (
  target: Record<string, unknown>,
  path: ReadonlyArray<string | number>,
  merge: (parent: Record<string, unknown> | unknown[]) => void,
): void => {
  // Walk to the container at `path`; tolerate missing segments (defensive).
  let cursor: unknown = target;
  for (const segment of path) {
    if (cursor == null || typeof cursor !== "object") {
      return;
    }
    cursor = (cursor as Record<string | number, unknown>)[segment];
  }
  if (cursor != null && typeof cursor === "object") {
    merge(cursor as Record<string, unknown> | unknown[]);
  }
};

/**
 * The error for a stream that ended before its last payload. graphql ends
 * every complete stream with a payload whose `hasNext` is false, and ends a
 * stream that was cut without one.
 */
export const createCutStreamError = (reader: string): Error =>
  new Error(
    `${reader}: the stream of the incremental result ended before its last payload, the one with \`hasNext: false\`, so the result is not whole. A stream ends so when its execution was aborted, or when its \`subsequentResults\` was closed with \`return()\`. Execute the operation again; a caller that aborted on purpose tests \`signal.aborted\`.`,
  );

/**
 * Drain every increment and fold it into one complete ExecutionResult.
 * Correctness-preserving fallback: streaming is lost, data is identical.
 *
 * The result must be handed over with its stream unread; it is then answered
 * whole or the promise rejects. graphql ends every complete stream with a
 * payload whose `hasNext` is false, and ends the stream of an aborted
 * execution, or one that was closed with `return()`, without that payload. A
 * stream that ends so is not merged from the part that arrived: the promise
 * rejects with an error that says the stream ended before its last payload.
 * An initial result whose `hasNext` is false is complete with no later
 * payload.
 *
 * A payload that the caller read from `subsequentResults` beforehand is not
 * seen here. The last payload still says `hasNext: false`, so the result is
 * answered as whole with the data of that payload missing.
 *
 * It takes no abort signal: the stream says by itself that it was cut. When
 * the execution aborts while a read of the stream is waiting, graphql rejects
 * that read and the promise rejects with the reason of the abort. When the
 * stream is read later, it ends short and the promise rejects with the error
 * above. A caller that aborted on purpose tests `signal.aborted`, not the
 * error.
 */
export const mergeIncremental = async (
  results: Pick<IncrementalResults, "initialResult" | "subsequentResults">,
): Promise<ExecutionResult> => {
  const { initialResult, subsequentResults } = results;
  let complete = initialResult.hasNext === false;
  const data = (initialResult.data ?? null) as Record<string, unknown> | null;
  const errors: unknown[] = [...(initialResult.errors ?? [])];
  const pendingById = new Map<string, PendingEntry>();
  for (const pending of initialResult.pending ?? []) {
    pendingById.set(pending.id, pending);
  }

  for await (const payload of subsequentResults) {
    // Only `false` says so: a payload without the member is not the last.
    complete = payload.hasNext === false;
    for (const pending of payload.pending ?? []) {
      pendingById.set(pending.id, pending);
    }
    for (const entry of payload.incremental ?? []) {
      const pending = pendingById.get(entry.id);
      if (!pending || data === null) {
        continue;
      }
      const path = [...pending.path, ...(entry.subPath ?? [])];
      if (entry.data !== undefined && entry.data !== null) {
        setAtPath(data, path, (container) => {
          Object.assign(container as Record<string, unknown>, entry.data);
        });
      }
      if (entry.items) {
        setAtPath(data, path, (container) => {
          if (Array.isArray(container)) {
            container.push(...(entry.items as unknown[]));
          }
        });
      }
      if (entry.errors) {
        errors.push(...entry.errors);
      }
    }
    for (const completed of payload.completed ?? []) {
      if (completed.errors) {
        errors.push(...completed.errors);
      }
    }
  }

  if (!complete) {
    throw createCutStreamError("mergeIncremental");
  }

  return errors.length > 0
    ? ({ data, errors } as ExecutionResult)
    : ({ data } as ExecutionResult);
};
