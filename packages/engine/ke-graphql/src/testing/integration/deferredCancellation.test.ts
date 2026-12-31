// =============================================================================
// Cancelling a deferred operation after its initial result, through a compiled
// schema and a live store: what the stream of the later payloads does when it
// is read after the abort, while it waits, and not at all.
// =============================================================================

import { describe, expect, it } from "vitest";
import {
  executeLocal,
  isIncrementalResults,
  mergeIncremental,
} from "../../lib/execution/index.js";
import {
  assertPresent,
  bootStore,
  catchRejection,
  countLoads,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_TTL,
  nodesOf,
} from "../index.js";

describe("a deferred operation aborted after its initial result", () => {
  const start = async (abortAtLoad?: number) => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });
    const controller = new AbortController();
    const { context, counted } = countLoads(
      api.createContext(store),
      (call) => {
        if (call === abortAtLoad) {
          controller.abort();
        }
      },
    );
    const execution = await executeLocal({
      schema: api.schema,
      source: DOCUMENTS_DEFERRED_QUERY,
      contextValue: context,
      abortSignal: controller.signal,
    });
    if (!isIncrementalResults(execution)) {
      throw new Error("the operation did not defer");
    }
    return { controller, counted, execution };
  };

  it("rejects a read made at once with the reason, then ends the stream", async () => {
    const { controller, execution } = await start();
    expect(execution.initialResult.hasNext).toBe(true);
    controller.abort();

    const error = await catchRejection(execution.subsequentResults.next());

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
    expect(await execution.subsequentResults.next()).toEqual({
      done: true,
      value: undefined,
    });
  });

  // graphql delivers the rejection to the reads it holds when it aborts. One
  // made later finds the stream ended, and no payload said `hasNext: false`
  // before: that is what tells it from the end of a complete execution.
  it("ends the stream without a rejection for a read made later", async () => {
    const { controller, execution } = await start();
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));

    const read = await execution.subsequentResults.next();

    expect(read).toEqual({ done: true, value: undefined });
    expect(controller.signal.aborted).toBe(true);
  });

  it("rejects the read that was waiting when a deferred load aborts", async () => {
    const { controller, counted, execution } = await start(
      DOCUMENTS_INITIAL_LOADS + 1,
    );
    // The initial result was answered before any author was loaded.
    expect(counted.loads).toBe(DOCUMENTS_INITIAL_LOADS);
    expect(controller.signal.aborted).toBe(false);

    const error = await catchRejection(execution.subsequentResults.next());

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
  });

  // The merge takes no signal. Read later, the stream ends with no rejection
  // and no last payload, and the merge refuses it by that alone.
  it("is not merged from the part that arrived, when it is read later", async () => {
    const { controller, execution } = await start();
    controller.abort();
    await new Promise((resolve) => setImmediate(resolve));

    const error = await catchRejection(mergeIncremental(execution));

    expect(error).not.toBe(controller.signal.reason);
    expect((error as Error).message).toContain(
      "mergeIncremental: the stream of the incremental result ended before its last payload",
    );
  });

  // Read at once, the read is waiting when graphql ends the stream, and the
  // rejection is graphql's.
  it("is not merged from the part that arrived, when it is read at once", async () => {
    const { controller, execution } = await start();
    controller.abort();

    const error = await catchRejection(mergeIncremental(execution));

    expect(error).toBe(controller.signal.reason);
  });

  it("is merged whole when the signal aborts on the last payload", async () => {
    const { controller, execution } = await start();
    const stream = execution.subsequentResults;
    execution.subsequentResults = (async function* () {
      for await (const payload of stream) {
        if (!payload.hasNext) {
          controller.abort();
        }
        yield payload;
      }
    })();

    const merged = await mergeIncremental(execution);

    expect(controller.signal.aborted).toBe(true);
    expect(merged.errors).toBeUndefined();
    const [first] = nodesOf<{ title: string; authors: unknown }>(
      merged.data?.docs,
    );
    assertPresent(first, "the first document");
    expect(first.title).toBe("One");
    expect(nodesOf(first.authors)).toEqual([{ name: "Ann" }]);
  });

  it("rejects nothing when nobody reads the stream", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", record);
    try {
      const { controller } = await start();
      controller.abort();
      // Node reports an unhandled rejection once the microtasks are done.
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("unhandledRejection", record);
    }

    expect(unhandled).toEqual([]);
  });

  it("changes nothing once the last payload was read", async () => {
    const { controller, execution } = await start();
    const payloads = [];
    for await (const payload of execution.subsequentResults) {
      payloads.push(payload);
    }
    expect(payloads.at(-1)?.hasNext).toBe(false);

    controller.abort();

    expect(await execution.subsequentResults.next()).toEqual({
      done: true,
      value: undefined,
    });
  });
});
