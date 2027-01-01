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
  catchRejection,
  countLoads,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_QUERY,
  DOCUMENTS_TTL,
} from "../index.js";

// Two fragments for each document: graphql delivers the three titles in a
// payload that announces another one, then the authors.
const TWO_FRAGMENTS = `{
  docs { edges { node {
    uri
    ... @defer(label: "title") { title }
    ... @defer(label: "authors") { authors { edges { node { name } } } }
  } } }
}`;

/** The pauses between an abort and the read that follows it. */
const PAUSES = [
  { pause: "no pause", wait: undefined },
  {
    pause: "five microtasks",
    wait: async () => {
      for (let turn = 0; turn < 5; turn += 1) {
        await Promise.resolve();
      }
    },
  },
  {
    pause: "a turn of the event loop",
    wait: () => new Promise<void>((resolve) => setImmediate(resolve)),
  },
];

describe("the payloads for Relay of an operation that is aborted", () => {
  /**
   * Reads the payloads as a consumer does, noting for each whether the signal
   * had aborted when it arrived. `abortAtLoad`, `abortBeforeRead` and
   * `abortAtPayload` are the places a test aborts from; `wait` is what the
   * consumer awaits between the abort and its next read.
   */
  const consume = async (options: {
    source?: string;
    abortBeforeCall?: boolean;
    abortAtLoad?: number;
    abortBeforeRead?: boolean;
    abortAtPayload?: number;
    wait?: () => Promise<void>;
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
      if (options.abortBeforeRead) {
        controller.abort();
        await options.wait?.();
      }
      for await (const _payload of adaptToRelayPayloads(execution, {
        signal: controller.signal,
      })) {
        arrivedAfterAbort.push(controller.signal.aborted);
        if (arrivedAfterAbort.length === options.abortAtPayload) {
          controller.abort();
          await options.wait?.();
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

  describe.each(PAUSES)(
    "when the consumer reads on after $pause",
    ({ wait }) => {
      it.each([
        { operation: "plain", source: DOCUMENTS_QUERY },
        { operation: "deferred", source: DOCUMENTS_DEFERRED_QUERY },
      ])(
        "yields nothing for a $operation operation whose signal aborts before the first read",
        async ({ source }) => {
          const { controller, arrivedAfterAbort, error } = await consume({
            source,
            abortBeforeRead: true,
            wait,
          });

          expect(error).toBe(controller.signal.reason);
          expect(arrivedAfterAbort).toEqual([]);
        },
      );

      it("yields nothing after the initial payload it aborted on", async () => {
        const { controller, arrivedAfterAbort, error } = await consume({
          abortAtPayload: 1,
          wait,
        });

        expect(error).toBe(controller.signal.reason);
        expect(arrivedAfterAbort).toEqual([false]);
      });

      // The second payload for Relay is the first of the three titles that one
      // graphql payload carries, with the authors still to come.
      it("yields nothing more of a graphql payload that is not the last", async () => {
        const { controller, arrivedAfterAbort, error } = await consume({
          source: TWO_FRAGMENTS,
          abortAtPayload: 2,
          wait,
        });

        expect(error).toBe(controller.signal.reason);
        expect(arrivedAfterAbort).toEqual([false, false]);
      });

      // The last payload of graphql carries two fragments, which translate
      // into the third and the fourth payload for Relay.
      it("yields nothing more of the last graphql payload", async () => {
        const { controller, arrivedAfterAbort, error } = await consume({
          abortAtPayload: 3,
          wait,
        });

        expect(error).toBe(controller.signal.reason);
        expect(arrivedAfterAbort).toEqual([false, false, false]);
      });

      it("ends without an error when it aborted on the last payload", async () => {
        const { controller, arrivedAfterAbort, error } = await consume({
          abortAtPayload: 4,
          wait,
        });

        expect(controller.signal.aborted).toBe(true);
        expect(error).toBeUndefined();
        expect(arrivedAfterAbort).toEqual([false, false, false, false]);
      });
    },
  );

  // Without the signal the adapter does not know of the abort: read later,
  // graphql's stream ends with no rejection and no last payload.
  it("yields the initial payload, then rejects without a final one, when it was not given the signal", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });
    const controller = new AbortController();
    const execution = await executeLocal({
      schema: api.schema,
      source: DOCUMENTS_DEFERRED_QUERY,
      contextValue: api.createContext(store),
      abortSignal: controller.signal,
    });
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));

    const payloads = adaptToRelayPayloads(execution);
    const initial = await payloads.next();
    const error = await catchRejection(payloads.next());

    expect(initial.value?.extensions?.is_final).toBeUndefined();
    expect((error as Error).message).toContain(
      "adaptToRelayPayloads: the stream of the incremental result ended before its last payload",
    );
    expect(await payloads.next()).toEqual({ done: true, value: undefined });
  });

  it("yields nothing after the initial payload when a deferred load aborts", async () => {
    const { controller, arrivedAfterAbort, error } = await consume({
      abortAtLoad: DOCUMENTS_INITIAL_LOADS + 1,
    });

    expect(error).toBe(controller.signal.reason);
    expect(arrivedAfterAbort).toEqual([false]);
  });
});
