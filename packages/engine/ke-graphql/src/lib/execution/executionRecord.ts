// =============================================================================
// What is remembered of an execution, beside the result it answered.
//
// The functions that read an incremental result take that result alone, and
// graphql's object says neither under which signal nor for which operation it
// was made. Both are kept here, for as long as the result itself is.
// =============================================================================

import type { ExecutionArgs } from "graphql";
import type { LocalExecutionResult } from "./types.js";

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

/** What is recorded for each result, by the result object itself. */
const executionRecord = {
  /** Adds to what is recorded for `result`, and returns that same object. */
  add<Result extends LocalExecutionResult>(
    result: Result,
    record: ExecutionRecord,
  ): Result {
    recordByResult.set(result, { ...recordByResult.get(result), ...record });
    return result;
  },

  /** What is recorded for `result`; nothing for one that was not recorded. */
  read(result: LocalExecutionResult): ExecutionRecord {
    return recordByResult.get(result) ?? {};
  },
};

export default executionRecord;
