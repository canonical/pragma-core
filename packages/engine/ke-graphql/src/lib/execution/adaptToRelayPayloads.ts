// =============================================================================
// The translation for Relay: a plain result into one payload, and graphql v17's
// 2023 payload format (pending/id/incremental/completed) into Relay's legacy
// shape (path/label per payload, is_final extension), as plain data, each
// deferred fragment whole.
// =============================================================================

import {
  type ExecutionResult,
  GraphQLError,
  Kind,
  type ValidatedExecutionArgs,
  validateExecutionArgs,
} from "graphql";
import findDeferredFragments from "./findDeferredFragments.js";
import { createCutStreamError, isIncrementalResults } from "./incremental.js";
import trackDelivered from "./trackDelivered.js";
import type {
  CompletedEntry,
  DeferredFragment,
  ExecutedOperation,
  IncrementalEntry,
  InitialIncrementalResult,
  LocalExecutionResult,
  PendingEntry,
  RelayLegacyPayload,
  SubsequentIncrementalResult,
} from "./types.js";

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

/** The one payload of a result that is not incremental. */
const translatePlain = (result: ExecutionResult): RelayLegacyPayload => ({
  ...(result.data !== undefined ? { data: result.data } : {}),
  ...(result.errors?.length ? { errors: toPlainErrors(result.errors) } : {}),
  // Relay reads a deferred fragment out of this payload only when it is
  // final: a store that enforces its shapes answers @defer in one result.
  extensions: { ...result.extensions, is_final: true },
});

/** The payload of the initial result, which has neither path nor label. */
const translateInitial = ({
  data,
  errors,
}: InitialIncrementalResult): RelayLegacyPayload => ({
  data: (data ?? null) as Record<string, unknown> | null,
  ...(errors?.length ? { errors: toPlainErrors(errors) } : {}),
});

/** The last payload with its mark, or one that is only the mark. */
const markFinal = (last: RelayLegacyPayload | undefined): RelayLegacyPayload =>
  last
    ? { ...last, extensions: { ...last.extensions, is_final: true } }
    : // Everything was flushed while hasNext was still true, or the final
      // payload only ended a stream — legacy Relay needs SOME payload with
      // is_final or it treats the operation as incomplete.
      { data: null, extensions: { is_final: true } };

/** The error for an `operation` member that graphql refuses, with its reasons. */
const createMismatchError = (
  reasons: ReadonlyArray<unknown>,
  cause: unknown,
): Error =>
  new Error(
    `adaptToRelayPayloads: the \`operation\` member of the incremental result is not the operation that was executed: ${reasons.map((reason) => (reason as Error).message).join("; ")} Give it the arguments the executor was given: schema, document, variableValues and operationName.`,
    { cause },
  );

/** The error for an `operation` member that is missing, or lacks a part. */
const createMissingError = (missing: string): Error =>
  new Error(
    `adaptToRelayPayloads: ${missing}. Add the arguments the executor was given: { ...results, operation: { schema, document, variableValues, operationName } }.`,
  );

/**
 * The operation of an incremental result, as graphql validates it before it
 * executes. An incremental result exists only when its arguments were valid,
 * so a member that is refused here, or missing, is not what was executed.
 * The parameter is wider than the type of the member: a cast, or a caller
 * without types, can pass a result that lacks any part of it.
 */
const validateOperation = (
  operation: Partial<ExecutedOperation> | undefined,
): ValidatedExecutionArgs => {
  if (operation == null) {
    throw createMissingError(
      "the incremental result has no `operation` member",
    );
  }
  const { schema, document } = operation;
  if (schema == null) {
    throw createMissingError(
      "the `operation` member of the incremental result has no `schema`",
    );
  }
  if (document?.kind !== Kind.DOCUMENT) {
    throw createMissingError(
      "the `operation` member of the incremental result has no parsed `document`, as graphql's `parse` returns it",
    );
  }
  let validated: ReturnType<typeof validateExecutionArgs>;
  try {
    validated = validateExecutionArgs({ ...operation, schema, document });
  } catch (cause) {
    // graphql throws, and does not answer errors, for what is no schema.
    throw createMismatchError([cause], cause);
  }
  if (!("operation" in validated)) {
    throw createMismatchError(validated, validated);
  }
  return validated;
};

/** Translates what comes after the initial payload, in the order it came. */
interface LaterTranslator {
  /** Those of the initial result that graphql does not announce. */
  completeInitial(): RelayLegacyPayload[];
  /** The payloads for one payload of graphql. */
  translate(payload: SubsequentIncrementalResult): RelayLegacyPayload[];
}

/** What gives payloads for Relay, taken after the steps less deep than it. */
interface TranslationStep {
  depth: number;
  take: () => RelayLegacyPayload[];
}

/** Keeps what an incremental result delivered, from its initial result on. */
const createLaterTranslator = (
  initialResult: InitialIncrementalResult,
  operation: ValidatedExecutionArgs,
): LaterTranslator => {
  const pendingById = new Map<string, PendingEntry>();
  // The fragments graphql announced, and those that had a payload without it.
  const known = new Set<string>();
  const announce = (pending: PendingEntry): void => {
    pendingById.set(pending.id, pending);
    known.add(identifyFragment(pending));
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
  const fragments = findDeferredFragments(operation);
  const foundByIdentity = new Map<string, DeferredFragment>();
  // Takes the fragments directly inside what was just delivered, after the
  // announcements that came with it: graphql announces the others never, so
  // they are complete already, and what is inside them is looked at in turn.
  const completeUnannounced = (
    found: ReadonlyArray<DeferredFragment>,
  ): RelayLegacyPayload[] =>
    found.flatMap((fragment) => {
      const { label, path } = fragment;
      const identity = identifyFragment(fragment);
      if (known.has(identity)) {
        foundByIdentity.set(identity, fragment);
        return [];
      }
      known.add(identity);
      const data = delivered.readObject(path);
      return [
        { data, path, ...(label === undefined ? {} : { label }) },
        ...completeUnannounced(fragment.findInner(data)),
      ];
    });

  const translateItems = (
    { path, label }: PendingEntry,
    items: ReadonlyArray<unknown>,
    entryErrors: ReadonlyArray<unknown>,
  ): RelayLegacyPayload[] => {
    const first = delivered.appendItems(path, items);
    const last = first + items.length - 1;
    const payloads = items.map((item, offset): RelayLegacyPayload => {
      const index = first + offset;
      const errors = entryErrors.filter(
        (error) => findItemIndex(error, path.length, first, last) === index,
      );
      return {
        data: item as Record<string, unknown>,
        path: [...path, index],
        ...(label ? { label } : {}),
        ...(errors.length > 0 ? { errors: toPlainErrors(errors) } : {}),
      };
    });
    withholdFailed(entryErrors);
    const unannounced = items.flatMap((item, offset) =>
      completeUnannounced(fragments.findInItem(path, first + offset, item)),
    );
    return [...payloads, ...unannounced];
  };

  const translateCompleted = (
    pending: PendingEntry | undefined,
    completed: CompletedEntry,
  ): RelayLegacyPayload[] => {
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
      return [];
    }
    withholdFailed(errors);
    const fragment = pending && foundByIdentity.get(identifyFragment(pending));
    return [
      {
        data,
        ...(pending ? { path: pending.path } : {}),
        ...(pending?.label ? { label: pending.label } : {}),
        ...(errors.length > 0 ? { errors: toPlainErrors(errors) } : {}),
      },
      ...completeUnannounced(fragment?.findInner(data) ?? []),
    ];
  };

  /** Adds the data of one entry of a fragment, and keeps its errors for it. */
  const addEntry = (
    pending: PendingEntry,
    { id, subPath, data, errors }: IncrementalEntry,
  ): void => {
    delivered.addFields([...pending.path, ...(subPath ?? [])], data ?? {});
    errorsById.set(id, [...(errorsById.get(id) ?? []), ...(errors ?? [])]);
  };

  /** Adds the data of each fragment; returns the steps for the streamed items. */
  const readIncremental = (
    entries: ReadonlyArray<IncrementalEntry>,
  ): TranslationStep[] =>
    entries.flatMap((entry) => {
      const pending = pendingById.get(entry.id);
      if (!pending) {
        return [];
      }
      const { items, errors } = entry;
      if (!items) {
        addEntry(pending, entry);
        return [];
      }
      return [
        {
          depth: pending.path.length,
          take: () => translateItems(pending, items, errors ?? []),
        },
      ];
    });

  // graphql gives the last values of a fragment and its completion in one
  // payload, so a fragment read here is whole and has not waited.
  const readCompleted = (
    entries: ReadonlyArray<CompletedEntry>,
  ): TranslationStep[] =>
    entries.map((completed) => {
      const pending = pendingById.get(completed.id);
      return {
        depth: pending?.path.length ?? 0,
        take: () => translateCompleted(pending, completed),
      };
    });

  initialResult.pending?.forEach(announce);

  return {
    completeInitial() {
      withholdFailed(initialResult.errors ?? []);
      return completeUnannounced(fragments.findInResult(initialResult.data));
    },

    translate({ pending, incremental, completed }) {
      pending?.forEach(announce);
      const steps = [
        ...readIncremental(incremental ?? []),
        ...readCompleted(completed ?? []),
      ];
      // A fragment and the items of a stream it holds can arrive together, and
      // an item together with a fragment inside it: the outer one goes first.
      // Its path is the shorter, and the sort keeps the order of equal lengths.
      steps.sort((a, b) => a.depth - b.depth);
      return steps.flatMap(({ take }) => take());
    },
  };
};

/**
 * Translate what `executeLocal` returns into the payloads Relay's network
 * layer consumes (its legacy shape).
 *
 * Everything the translation depends on is in the arguments. An incremental
 * result holds its operation as its `operation` member (`ExecutedOperation`),
 * and a result without it is a type error. A copy made with a spread keeps it.
 * A result of graphql's own `experimentalExecuteIncrementally` has none: its
 * caller adds the member from the arguments it executed with.
 *
 * The member must be those very arguments. The first read throws, before any
 * payload, when the result has no `operation` or when graphql refuses it: a
 * required variable without a value, no `operationName` for a document that
 * holds several operations, a name the document does not hold. Such a member
 * cannot be what was executed, and the fragments could not be found with it.
 * Values that differ from those executed and are still valid cannot be told
 * apart: with `if: $on` on a `@defer`, `on: false` in the member where the
 * execution had `on: true` leaves out a payload, with no error.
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
 * An error is yielded with the fragment graphql names for it. That is one
 * fragment, unless a field that several fragments share fails and cannot be
 * null: each of them fails, and each yields the error.
 *
 * One thing is not repeated: a field that failed, once its error was yielded.
 * Relay would drop the error it keeps for the field on reading the field again
 * without it. The field is found by the `path` of the error, so an error
 * without one leaves its field in. A list item that an error emptied stays, as
 * null: without it the items after it would change places.
 *
 * graphql does not announce a fragment whose every field an earlier payload
 * already held. It gets its payload too, right after what delivered the last of
 * those fields and the fragment around it: Relay applies a deferred fragment,
 * and what is deferred inside it, only on a payload of its own. Such a fragment
 * is found in `result.operation`, on the objects its type condition holds for;
 * on an interface or a union that takes the `__typename` that relay-compiler
 * selects.
 * Fragments are told apart by label and path, so two without a label on the
 * same object count as one: when either adds nothing, the two get one payload.
 * relay-compiler labels every deferred fragment. An operation that passes
 * arguments to fragments, an experiment of graphql's parser, has only the
 * fragments graphql announces.
 *
 * A streamed item that is null, or that an error emptied, is a payload whose
 * `data` is null, and relay-runtime 21 rejects the operation on it. Only when
 * it is the last payload and has no error does Relay skip it instead, and the
 * item is then missing from the list. A null item that comes with the initial
 * payload is read as null. Put `@stream` only on a list that holds no null item.
 *
 * A payload is never changed after it is yielded. Two payloads can share an
 * object, so a consumer reads them and does not change them.
 *
 * The payloads are plain data: each `GraphQLError` is yielded as the object
 * its `toJSON()` returns, so the clone that `structuredClone` or `postMessage`
 * makes of a payload is equal to it in content. What a custom resolver
 * returns, and the `extensions` it gives an error, are yielded as they are: a
 * function in one of them makes the payload impossible to clone.
 *
 * The objects in `data` have no prototype: graphql builds its results with
 * `Object.create(null)`, and the objects the adapter builds for a deferred
 * fragment are the same. As observed, relay-runtime 21.0.1 accepts them and
 * relay-runtime 18.2.0 failed on them with "hasOwnProperty is not a
 * function"; no other version was tried. An application whose Relay fails so
 * copies each payload in its own fetch function, for example with
 * `structuredClone`, whose clone has prototypes. The adapter makes no copy.
 *
 * An incremental result must be handed over with its stream unread; its
 * payloads then end with `is_final` or the read rejects. graphql ends every
 * complete stream with a payload whose `hasNext` is false, and ends the
 * stream of an aborted execution, or one that was closed with `return()`,
 * without that payload. No `is_final` is put on a stream that ends so: the
 * read rejects with an error that says the stream ended before its last
 * payload. An initial result whose `hasNext` is false is complete with no
 * later payload.
 *
 * A payload that the caller read from `subsequentResults` beforehand is not
 * seen here. The last payload still says `hasNext: false`, so the payloads
 * end with `is_final` with the data of that payload missing.
 *
 * `options.signal` is the `abortSignal` the caller gave to `executeLocal`.
 * With it, no payload is yielded after it aborts: the next read rejects with
 * `signal.reason`, whether the payload it would have yielded was still to come
 * from graphql or already here, and whether the result is plain or
 * incremental. An abort after the last payload changes nothing. Without it,
 * the payloads already translated when the execution aborts are still
 * yielded, and so is the one payload of a plain result; the read then rejects
 * as graphql ends the stream, with the reason of the abort when a read was
 * waiting and with the error above otherwise.
 *
 * The stream of an incremental result is closed when the read ends, however
 * it ends: on the last payload, on an error, or when the consumer stops. What
 * is closed is the stream given: a caller that wraps `subsequentResults` in a
 * generator of its own must forward `return()` for the close to reach
 * graphql, and a generator function forwards it only once it was read from.
 *
 * @experimental Coupled to graphql v17's 2023 incremental payload
 * format (pending/incremental/completed) — the reason `graphql` is pinned
 * exactly. May need adjustment when the payload shape changes.
 */
export async function* adaptToRelayPayloads(
  result: LocalExecutionResult,
  options: { signal?: AbortSignal } = {},
): AsyncGenerator<RelayLegacyPayload, void, void> {
  const { signal } = options;
  if (!isIncrementalResults(result)) {
    signal?.throwIfAborted();
    yield translatePlain(result);
    return;
  }
  const { initialResult, subsequentResults, operation } = result;
  try {
    signal?.throwIfAborted();
    const translator = createLaterTranslator(
      initialResult,
      validateOperation(operation),
    );

    yield translateInitial(initialResult);
    for (const payload of translator.completeInitial()) {
      signal?.throwIfAborted();
      yield payload;
    }

    // What came with the last payload of graphql waits here for its end: the
    // final one needs is_final.
    const buffered: RelayLegacyPayload[] = [];
    let complete = initialResult.hasNext === false;
    for await (const payload of subsequentResults) {
      // Only `false` says so: a payload without the member is not the last.
      complete = payload.hasNext === false;
      for (const translated of translator.translate(payload)) {
        buffered.push(translated);
      }
      while (!complete && buffered.length > 0) {
        signal?.throwIfAborted();
        yield buffered.shift() as RelayLegacyPayload;
      }
    }
    if (!complete) {
      signal?.throwIfAborted();
      throw createCutStreamError("adaptToRelayPayloads");
    }
    while (buffered.length > 1) {
      signal?.throwIfAborted();
      yield buffered.shift() as RelayLegacyPayload;
    }
    signal?.throwIfAborted();
    yield markFinal(buffered.shift());
  } finally {
    // graphql keeps a deferred execution open until its stream is closed.
    await subsequentResults.return();
  }
}
