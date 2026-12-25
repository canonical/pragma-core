// =============================================================================
// Incremental delivery support, graphql v17.
//
// - executeLocal: graphql() for plain documents, experimentalExecuteIncrementally
//   when the document uses @defer/@stream
// - mergeIncremental: drain-and-merge fallback — folds every increment into
//   one complete result (used by the handler for non-multipart clients and by
//   Path B static extraction)
// - adaptToRelayPayloads: translates a plain result into one payload for
//   Relay, and v17's 2023 payload format (pending/id/incremental/completed)
//   into Relay's legacy shape (path/label per payload, is_final extension),
//   as plain data, each deferred fragment whole
// =============================================================================

import {
  type DocumentNode,
  type ExecutionArgs,
  type ExecutionResult,
  execute,
  experimentalExecuteIncrementally,
  GraphQLError,
  type GraphQLSchema,
  parse,
  validate,
  validateExecutionArgs,
} from "graphql";
import { readsStoreData, refusalError, storeRefusal } from "../gate/index.js";
import type { CompilerContext } from "../shared/index.js";
import findEnclosingFragments from "./findEnclosingFragments.js";
import trackDelivered from "./trackDelivered.js";
import type {
  IncrementalResults,
  LocalExecutionResult,
  PendingEntry,
  RelayLegacyPayload,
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
   * Cancels the execution, and ends the reading of its result by
   * `adaptToRelayPayloads` and `mergeIncremental`. `executeLocal` documents how an aborted call
   * settles.
   */
  abortSignal?: AbortSignal;
}

/** What the functions that read a result afterwards know of its execution. */
interface ExecutionRecord {
  /**
   * The signal it was executed under. graphql ends the stream of an aborted
   * execution as it ends a complete one once its rejection was delivered, so
   * the stream alone does not tell a reader that it was cut short.
   */
  signal?: AbortSignal;
  /**
   * The operation of an incremental result. graphql does not announce every
   * deferred fragment, so the payloads alone do not tell a reader which ones
   * the operation has.
   */
  operation?: Pick<
    ExecutionArgs,
    "schema" | "document" | "variableValues" | "operationName"
  >;
}

const recordByResult = new WeakMap<LocalExecutionResult, ExecutionRecord>();

/** Adds to what is recorded for `result`, and returns it. */
const recordExecution = <Result extends LocalExecutionResult>(
  result: Result,
  record: ExecutionRecord | undefined,
): Result => {
  recordByResult.set(result, { ...recordByResult.get(result), ...record });
  return result;
};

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
 * `abortSignal` cancels the execution and nothing before it. The signal is
 * handed to graphql's executor, and remembered for the result, so that
 * `adaptToRelayPayloads` and `mergeIncremental` stop when it aborts. The
 * operation of an incremental result is remembered too, not its context, for
 * `adaptToRelayPayloads`. How an
 * aborted call settles depends on when the signal aborts, so a caller tests
 * `signal.aborted`, not the error class:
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
 *   as at the end of a complete stream. A caller that reads the stream itself
 *   tests `signal.aborted` when it ends. A stream nobody reads rejects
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
): Promise<LocalExecutionResult> =>
  recordExecution(await executeGated(args), { signal: args.abortSignal });

/** `executeLocal`, before the signal is recorded for its result. */
const executeGated = async (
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
  const run = async (): Promise<LocalExecutionResult> =>
    usesIncrementalDirectives(args.source) ||
    schemaCarriesIncrementalDirectives(args.schema)
      ? recordExecution(
          (await experimentalExecuteIncrementally(
            executionArgs,
          )) as LocalExecutionResult,
          { operation },
        )
      : execute(executionArgs);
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
  const executed = recordExecution(await run(), { signal: args.abortSignal });
  return isIncrementalResults(executed)
    ? await mergeIncremental(executed)
    : executed;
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
 * Drain every increment and fold it into one complete ExecutionResult.
 * Correctness-preserving fallback: streaming is lost, data is identical.
 *
 * Rejects with `signal.reason` when the `abortSignal` given to `executeLocal`
 * aborts before the last payload was read, never answering a part of the data
 * as the whole.
 */
export const mergeIncremental = async (
  results: IncrementalResults,
): Promise<ExecutionResult> => {
  const { initialResult, subsequentResults } = results;
  let complete = false;
  const data = (initialResult.data ?? null) as Record<string, unknown> | null;
  const errors: unknown[] = [...(initialResult.errors ?? [])];
  const pendingById = new Map<string, PendingEntry>();
  for (const pending of initialResult.pending ?? []) {
    pendingById.set(pending.id, pending);
  }

  for await (const payload of subsequentResults) {
    complete = !payload.hasNext;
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
    recordByResult.get(results)?.signal?.throwIfAborted();
  }

  return errors.length > 0
    ? ({ data, errors } as ExecutionResult)
    : ({ data } as ExecutionResult);
};

/**
 * The same incremental execution with `map` applied to the initial result and
 * to each later payload. What is recorded for the execution holds for the
 * returned object too, which a copy made by hand would not have.
 */
export const mapIncrementalResults = (
  results: IncrementalResults,
  map: <Payload extends object>(payload: Payload) => Payload,
): IncrementalResults =>
  recordExecution(
    {
      initialResult: map(results.initialResult),
      subsequentResults: (async function* () {
        for await (const payload of results.subsequentResults) {
          yield map(payload);
        }
      })(),
    },
    recordByResult.get(results),
  );

// A GraphQLError instance loses its locations, path and extensions when it is
// cloned or posted to another thread: they are not own enumerable properties.
// Its toJSON() is the plain object a response carries. Anything else (an
// error already formatted) is yielded as it was given.
const toPlainErrors = (errors: ReadonlyArray<unknown>): unknown[] =>
  errors.map((error) =>
    error instanceof GraphQLError ? error.toJSON() : error,
  );

/** An error as graphql or a caller's formatter gives it: the path may be gone. */
interface ErrorWithPath {
  path?: ReadonlyArray<string | number>;
}

// graphql groups streamed items, with the errors of all of them beside the
// group, while Relay takes one payload per item. An error belongs to the item
// whose list index its path names; one that names none of the group (a caller's
// error formatter may drop the path) goes with the last item, so none is lost.
const findItemIndex = (
  error: unknown,
  depth: number,
  first: number,
  last: number,
): number => {
  const { path } = error as ErrorWithPath;
  const index = path?.[depth];
  return typeof index === "number" && index >= first && index <= last
    ? index
    : last;
};

const identifyFragment = ({
  label,
  path,
}: Pick<PendingEntry, "label" | "path">): string =>
  JSON.stringify([label, path]);

const measureDepth = ({ path }: RelayLegacyPayload): number =>
  path?.length ?? 0;

/**
 * Translate what `executeLocal` returns into the payloads Relay's network
 * layer consumes (its legacy shape).
 *
 * A plain result yields exactly one payload: its `data` when it has one, its
 * errors when it has some, its `extensions`, and no `path`. An incremental
 * result yields several: the initial payload, then one payload per streamed
 * item and one per deferred fragment, with path + label and its errors. The
 * last payload, and so the only one of a plain result, has `is_final` in its
 * extensions.
 *
 * The payload of a deferred fragment is at the fragment's own path and holds
 * all the data delivered so far at that path, not only what is new. graphql
 * leaves out of a deferred payload what an earlier one said, while Relay reads
 * each payload on its own and takes a missing field for one the server did not
 * send. A fragment therefore repeats the object it is on: one on a list item
 * repeats that item, and each one at the root repeats the whole result. The
 * payloads are yielded as graphql finishes the fragments: none waits for
 * another. The adapter keeps the whole result until the stream ends.
 *
 * One thing is not repeated: a field that failed, once its error was yielded.
 * Relay would drop the error it keeps for the field on reading the field again
 * without it. The field is found by the `path` of the error, so an error
 * without one leaves its field in.
 *
 * graphql does not announce a fragment whose every field an earlier payload
 * already held. When such a fragment holds a deferred one that is delivered,
 * it gets a payload too, just before it: Relay looks for the inner fragment
 * only in what it read for the outer one. When it holds none, it gets no
 * payload while other fragments are to come.
 *
 * A payload is never changed after it is yielded. Two payloads can share an
 * object, so a consumer reads them and does not change them.
 *
 * The payloads are plain data: each `GraphQLError` is yielded as the object
 * its `toJSON()` returns, so a payload survives `structuredClone` and
 * `postMessage` unchanged. What a custom resolver returns, and the
 * `extensions` it gives an error, are yielded as they are: a function in one
 * of them makes the payload impossible to clone.
 *
 * No payload is yielded after the `abortSignal` given to `executeLocal`
 * aborts: the next read rejects with `signal.reason`, whether the payload it
 * would have yielded was still to come from graphql or already here, and
 * whether the result is plain or incremental. An abort after the last payload
 * changes nothing.
 *
 * The signal and the operation belong to the object `executeLocal` returned. A
 * copy of that object has neither, so the payloads of a copy do not stop at an
 * abort and leave out the fragments that graphql did not announce.
 *
 * @experimental Coupled to graphql v17's 2023 incremental payload
 * format (pending/incremental/completed) — the reason `graphql` is pinned
 * exactly. May need adjustment when the payload shape changes.
 */
export async function* adaptToRelayPayloads(
  result: LocalExecutionResult,
): AsyncGenerator<RelayLegacyPayload, void, void> {
  const { signal, operation } = recordByResult.get(result) ?? {};
  signal?.throwIfAborted();
  if (!isIncrementalResults(result)) {
    yield {
      ...(result.data !== undefined ? { data: result.data } : {}),
      ...(result.errors?.length
        ? { errors: toPlainErrors(result.errors) }
        : {}),
      // Relay reads a deferred fragment out of this payload only when it is
      // final: a store that enforces its shapes answers @defer in one result.
      extensions: { ...result.extensions, is_final: true },
    };
    return;
  }
  const { initialResult, subsequentResults } = result;
  const pendingById = new Map<string, PendingEntry>();
  const announced = new Set<string>();
  const announce = (pending: PendingEntry): void => {
    pendingById.set(pending.id, pending);
    announced.add(identifyFragment(pending));
  };
  const errorsById = new Map<string, unknown[]>();
  const delivered = trackDelivered(initialResult.data);
  const withholdFailed = (errors: ReadonlyArray<unknown>): void => {
    for (const { path } of errors as ReadonlyArray<ErrorWithPath>) {
      if (path) {
        delivered.withholdFailed(path);
      }
    }
  };
  // Fragments that graphql leaves unannounced; see findEnclosingFragments.
  const validated = operation ? validateExecutionArgs(operation) : [];
  const findUnannounced = (pending: PendingEntry) =>
    findEnclosingFragments(validated, pending).filter(
      (fragment) => !announced.has(identifyFragment(fragment)),
    );
  for (const pending of initialResult.pending ?? []) {
    announce(pending);
  }

  yield {
    data: (initialResult.data ?? null) as Record<string, unknown> | null,
    ...(initialResult.errors?.length
      ? { errors: toPlainErrors(initialResult.errors) }
      : {}),
  };
  withholdFailed(initialResult.errors ?? []);

  const buffered: RelayLegacyPayload[] = [];
  for await (const payload of subsequentResults) {
    const translated: RelayLegacyPayload[] = [];
    for (const pending of payload.pending ?? []) {
      announce(pending);
    }
    for (const entry of payload.incremental ?? []) {
      const pending = pendingById.get(entry.id);
      if (!pending) {
        continue;
      }
      if (!entry.items) {
        delivered.addFields(
          [...pending.path, ...(entry.subPath ?? [])],
          entry.data ?? {},
        );
        errorsById.set(entry.id, [
          ...(errorsById.get(entry.id) ?? []),
          ...(entry.errors ?? []),
        ]);
        continue;
      }
      const first = delivered.appendItems(pending.path, entry.items);
      const last = first + entry.items.length - 1;
      for (const [offset, item] of entry.items.entries()) {
        const index = first + offset;
        const errors = (entry.errors ?? []).filter(
          (error) =>
            findItemIndex(error, pending.path.length, first, last) === index,
        );
        translated.push({
          data: item as Record<string, unknown>,
          path: [...pending.path, index],
          ...(pending.label ? { label: pending.label } : {}),
          ...(errors.length > 0 ? { errors: toPlainErrors(errors) } : {}),
        });
      }
      withholdFailed(entry.errors ?? []);
    }
    // graphql gives the last values of a fragment and its completion in one
    // payload, so a fragment read here is whole and has not waited.
    for (const completed of payload.completed ?? []) {
      const pending = pendingById.get(completed.id);
      const errors = [
        ...(errorsById.get(completed.id) ?? []),
        ...(completed.errors ?? []),
      ];
      const data =
        pending && !completed.errors?.length
          ? delivered.readObject(pending.path)
          : null;
      // A stream that ends: each of its items had a payload of its own.
      if (data === null && errors.length === 0) {
        continue;
      }
      for (const fragment of pending ? findUnannounced(pending) : []) {
        announced.add(identifyFragment(fragment));
        translated.push({
          data: delivered.readObject(fragment.path),
          ...fragment,
        });
      }
      translated.push({
        data,
        ...(pending ? { path: pending.path } : {}),
        ...(pending?.label ? { label: pending.label } : {}),
        ...(errors.length > 0 ? { errors: toPlainErrors(errors) } : {}),
      });
      withholdFailed(errors);
    }
    // A fragment and the items of a stream it holds can arrive together, and
    // an item together with a fragment inside it: the outer one goes first.
    // Its path is the shorter, and the sort keeps the order of equal lengths.
    translated.sort((a, b) => measureDepth(a) - measureDepth(b));
    for (const one of translated) {
      buffered.push(one);
    }
    // Flush all but the last buffered payload; the final one needs is_final.
    if (payload.hasNext) {
      while (buffered.length > 0) {
        signal?.throwIfAborted();
        yield buffered.shift() as RelayLegacyPayload;
      }
    }
  }

  while (buffered.length > 1) {
    signal?.throwIfAborted();
    yield buffered.shift() as RelayLegacyPayload;
  }
  signal?.throwIfAborted();
  const last = buffered.shift();
  if (last) {
    yield { ...last, extensions: { ...last.extensions, is_final: true } };
  } else {
    // Everything was flushed while hasNext was still true, or the final
    // payload only ended a stream — legacy Relay needs SOME payload with
    // is_final or it treats the operation as incomplete.
    yield { data: null, extensions: { is_final: true } };
  }
}
