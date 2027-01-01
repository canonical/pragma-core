import type {
  ExecutionArgs,
  ExperimentalIncrementalExecutionResults,
} from "graphql";
import { describe, it } from "vitest";
import { adaptToRelayPayloads } from "./adaptToRelayPayloads.js";
import { isIncrementalResults, mergeIncremental } from "./incremental.js";
import type {
  ExecutedOperation,
  IncrementalResults,
  LocalExecutionResult,
} from "./types.js";

declare const local: LocalExecutionResult;
declare const incremental: IncrementalResults;
declare const ofGraphql: ExperimentalIncrementalExecutionResults;
declare const operation: ExecutedOperation;
declare const executionArgs: ExecutionArgs;
declare const signal: AbortSignal;

describe("adaptToRelayPayloads", () => {
  it("takes what executeLocal returns, with or without the signal", () => {
    adaptToRelayPayloads(local);
    adaptToRelayPayloads(local, {});
    adaptToRelayPayloads(local, { signal });
  });

  it("takes a copy of an incremental result, which keeps its operation", () => {
    adaptToRelayPayloads({ ...incremental });
    adaptToRelayPayloads({ ...incremental, initialResult: { data: null } });
  });

  it("refuses an incremental result without its operation", () => {
    // @ts-expect-error: a result of graphql's own executor has no `operation`
    adaptToRelayPayloads(ofGraphql);
    const { initialResult, subsequentResults } = incremental;
    // @ts-expect-error: `operation` was left out of the copy
    adaptToRelayPayloads({ initialResult, subsequentResults });
    const withoutOperation = { initialResult, subsequentResults };
    // @ts-expect-error: in a variable too, where no excess property check runs
    adaptToRelayPayloads(withoutOperation);
    // @ts-expect-error: nor is it a plain result, with a member of one beside it
    adaptToRelayPayloads({ ...ofGraphql, extensions: {} });
    // @ts-expect-error: whatever members of a plain result it has
    adaptToRelayPayloads({ ...ofGraphql, data: null, errors: [] });
  });

  it("takes a result of graphql's own executor once it has its operation", () => {
    adaptToRelayPayloads({ ...ofGraphql, operation });
  });

  it("takes the arguments graphql's executor was given as the operation", () => {
    adaptToRelayPayloads({ ...ofGraphql, operation: executionArgs });
    adaptToRelayPayloads({
      ...ofGraphql,
      operation: { ...operation, variableValues: null, operationName: null },
    });
  });
});

describe("mergeIncremental", () => {
  it("takes an incremental result, and no signal", () => {
    mergeIncremental(incremental);
    // @ts-expect-error: the merge takes the result alone
    mergeIncremental(incremental, { signal });
  });

  it("takes a result of graphql's own executor: it reads no operation", () => {
    mergeIncremental(ofGraphql);
  });
});

describe("isIncrementalResults", () => {
  it("takes what executeLocal returns", () => {
    isIncrementalResults(local);
  });

  it("refuses a result of graphql's own executor, which has no operation", () => {
    // @ts-expect-error: test `"initialResult" in result`, then add `operation`
    isIncrementalResults(ofGraphql);
  });
});
