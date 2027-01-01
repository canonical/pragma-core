// =============================================================================
// Shared types for the execution domain: the graphql v17 incremental
// delivery payload shapes and the Relay legacy payload they translate to.
// Grouped here because executeLocal, the drain-and-merge fallback, the Relay
// adapter, and the HTTP handler all exchange these shapes. The deferred
// fragment that the adapter looks for in a result is here too.
//
// The structural types mirror graphql v17's published shapes rather than
// importing them: this module is the single place that would absorb a
// format change.
// =============================================================================

import type { DocumentNode, ExecutionResult, GraphQLSchema } from "graphql";

/** A pending entry announcing a deferred fragment or stream (2023 format). */
export interface PendingEntry {
  id: string;
  path: ReadonlyArray<string | number>;
  label?: string;
}

/** One incremental delivery: deferred data or streamed items for a pending id. */
export interface IncrementalEntry {
  id: string;
  data?: Record<string, unknown> | null;
  items?: ReadonlyArray<unknown>;
  subPath?: ReadonlyArray<string | number>;
  errors?: ReadonlyArray<unknown>;
}

/** A completion notice for a pending id, with errors when the fragment failed. */
export interface CompletedEntry {
  id: string;
  errors?: ReadonlyArray<unknown>;
}

/** The initial result of an incremental execution (data + pending list). */
export interface InitialIncrementalResult extends ExecutionResult {
  pending?: ReadonlyArray<PendingEntry>;
  hasNext?: boolean;
}

/** A subsequent incremental payload (2023 format). */
export interface SubsequentIncrementalResult {
  pending?: ReadonlyArray<PendingEntry>;
  incremental?: ReadonlyArray<IncrementalEntry>;
  completed?: ReadonlyArray<CompletedEntry>;
  hasNext: boolean;
}

/**
 * The operation that an incremental result answers: what was executed, without
 * the context it was executed in.
 *
 * `adaptToRelayPayloads` needs it. graphql does not announce a deferred
 * fragment whose every field an earlier payload already held, so the payloads
 * alone do not say which deferred fragments the operation has. The adapter
 * finds them in the document, on the types of the schema, for the values of
 * the variables.
 *
 * `executeLocal` writes it. A caller of graphql's own
 * `experimentalExecuteIncrementally` writes it from the arguments it gave that
 * function: `{ ...results, operation: { schema, document, variableValues,
 * operationName } }`. Each member takes what graphql's `ExecutionArgs` takes
 * for it, so those arguments are an `ExecutedOperation` as they are.
 *
 * The members must be the very arguments the executor was given.
 * `adaptToRelayPayloads` throws when they cannot have been: a required
 * variable without a value, no `operationName` for a document that holds
 * several operations, a name the document does not hold. It cannot tell values
 * that differ and are still valid: with `if: $on` on a `@defer`, `on: false`
 * here where the execution had `on: true` gives wrong payloads and no error.
 *
 * The check is graphql's own, which coerces the variables a second time: the
 * `parseValue` of a custom scalar runs again on each value, so it must give
 * the same answer twice.
 */
export interface ExecutedOperation {
  /** The schema the operation was executed against. */
  readonly schema: GraphQLSchema;
  /** The document that was executed, parsed. */
  readonly document: DocumentNode;
  /** The values of the operation's variables, as the executor was given them. */
  readonly variableValues?: { readonly [variable: string]: unknown } | null;
  /** Which operation of the document was executed, when it holds several. */
  readonly operationName?: string | null;
}

/**
 * An incremental execution: the initial result, the payload stream, and the
 * operation they answer. A copy made with a spread keeps all three.
 */
export interface IncrementalResults {
  initialResult: InitialIncrementalResult;
  subsequentResults: AsyncGenerator<SubsequentIncrementalResult, void, void>;
  /**
   * The operation that was executed. `adaptToRelayPayloads` reads it to find
   * the deferred fragments that graphql does not announce.
   */
  readonly operation: ExecutedOperation;
}

/**
 * What executeLocal returns: a plain result or an incremental stream. The
 * plain one has no `initialResult`, so an incremental result that lacks its
 * `operation` is not taken for a plain result that has members beside its own.
 */
export type LocalExecutionResult =
  (ExecutionResult & { initialResult?: never }) | IncrementalResults;

/**
 * A payload in Relay's legacy incremental shape (path/label, is_final).
 *
 * The objects in `data` have no prototype, as graphql builds them:
 * `adaptToRelayPayloads` says which versions of Relay accept that.
 */
export interface RelayLegacyPayload {
  data?: Record<string, unknown> | null;
  errors?: ReadonlyArray<unknown>;
  path?: ReadonlyArray<string | number>;
  label?: string;
  extensions?: Record<string, unknown>;
}

/** Where a value is in a result: the keys and list indexes that lead to it. */
export type ResultPath = ReadonlyArray<string | number>;

/** A deferred fragment of the operation, at one place of the result. */
export interface DeferredFragment {
  label?: string;
  path: ResultPath;
  /**
   * The deferred fragments written directly inside this one, each before those
   * that come later in the document, given the object at `path` once this
   * fragment was delivered.
   */
  findInner(object: unknown): DeferredFragment[];
}
