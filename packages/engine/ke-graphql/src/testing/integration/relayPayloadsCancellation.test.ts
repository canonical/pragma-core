// =============================================================================
// The payloads for Relay of an operation that is aborted, through a compiled
// schema and a live store: what a consumer still receives, and how its read
// ends, for each moment at which the signal aborts.
// =============================================================================

import { AbortedGraphQLExecutionError } from "graphql";
import { describe, expect, it } from "vitest";
import {
  adaptToRelayPayloads,
  executeLocal,
} from "../../lib/execution/index.js";
import {
  bootStore,
  countLoads,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_QUERY,
  DOCUMENTS_TTL,
} from "../index.js";

describe("the payloads for Relay of an operation that is aborted", () => {
  /**
   * Reads the payloads as a consumer does, noting for each whether the signal
   * had aborted when it arrived. `abortAtLoad` and `abortAtPayload` are the two
   * places a test aborts from.
   */
  const consume = async (options: {
    source?: string;
    abortBeforeCall?: boolean;
    abortAtLoad?: number;
    abortAtPayload?: number;
  }) => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });
    const controller = new AbortController();
    if (options.abortBeforeCall) {
      controller.abort();
    }
    const { context } = countLoads(api.createContext(store), (call) => {
      if (call === options.abortAtLoad) {
        controller.abort();
      }
    });
    const arrivedAfterAbort: boolean[] = [];
    let error: unknown;
    try {
      const execution = await executeLocal({
        schema: api.schema,
        source: options.source ?? DOCUMENTS_DEFERRED_QUERY,
        contextValue: context,
        abortSignal: controller.signal,
      });
      for await (const _payload of adaptToRelayPayloads(execution)) {
        arrivedAfterAbort.push(controller.signal.aborted);
        if (arrivedAfterAbort.length === options.abortAtPayload) {
          controller.abort();
        }
      }
    } catch (caught) {
      error = caught;
    }
    return { controller, arrivedAfterAbort, error };
  };

  it("yields four payloads for the deferred operation and one for the plain one when the signal never aborts", async () => {
    const deferred = await consume({});
    const plain = await consume({ source: DOCUMENTS_QUERY });

    expect(deferred.error).toBeUndefined();
    expect(deferred.arrivedAfterAbort).toEqual([false, false, false, false]);
    expect(plain.error).toBeUndefined();
    expect(plain.arrivedAfterAbort).toEqual([false]);
  });

  it.each([
    { operation: "plain", source: DOCUMENTS_QUERY },
    { operation: "deferred", source: DOCUMENTS_DEFERRED_QUERY },
  ])(
    "yields nothing for a $operation operation when the signal aborted before graphql starts",
    async ({ source }) => {
      const { controller, arrivedAfterAbort, error } = await consume({
        source,
        abortBeforeCall: true,
      });

      expect(error).toBe(controller.signal.reason);
      expect(arrivedAfterAbort).toEqual([]);
    },
  );

  it.each([
    { operation: "plain", source: DOCUMENTS_QUERY },
    { operation: "deferred", source: DOCUMENTS_DEFERRED_QUERY },
  ])(
    "yields nothing for a $operation operation when the signal aborts while graphql executes",
    async ({ source }) => {
      const { controller, arrivedAfterAbort, error } = await consume({
        source,
        abortAtLoad: 1,
      });

      expect(controller.signal.aborted).toBe(true);
      expect(error).toBeInstanceOf(AbortedGraphQLExecutionError);
      expect(arrivedAfterAbort).toEqual([]);
    },
  );

  it("yields nothing after the initial payload when the consumer aborts on it", async () => {
    const { controller, arrivedAfterAbort, error } = await consume({
      abortAtPayload: 1,
    });

    expect(error).toBe(controller.signal.reason);
    expect(arrivedAfterAbort).toEqual([false]);
  });

  it("yields nothing after the initial payload when a deferred load aborts", async () => {
    const { controller, arrivedAfterAbort, error } = await consume({
      abortAtLoad: DOCUMENTS_INITIAL_LOADS + 1,
    });

    expect(error).toBe(controller.signal.reason);
    expect(arrivedAfterAbort).toEqual([false]);
  });

  // The last payload of graphql carries two fragments, which translate into
  // the third and the fourth payload for Relay. Aborting on the third leaves
  // the fourth already translated: nothing is read from graphql any more, so
  // nothing rejects, and a consumer that keeps reading receives it.
  it("still yields a payload translated from the same graphql payload as the one the consumer aborted on", async () => {
    const { controller, arrivedAfterAbort, error } = await consume({
      abortAtPayload: 3,
    });

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBeUndefined();
    expect(arrivedAfterAbort).toEqual([false, false, false, true]);
  });
});
