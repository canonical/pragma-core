// =============================================================================
// Cancelling a local execution with an abort signal, through a compiled
// schema and a live store: how the call settles when the signal aborts before
// graphql starts and while it executes, which steps the signal does not reach,
// and a store that enforces its shapes.
// =============================================================================

import type { Store } from "@canonical/ke";
import { AbortedGraphQLExecutionError, type ExecutionResult } from "graphql";
import { describe, expect, it } from "vitest";
import { executeLocal } from "../../lib/execution/index.js";
import { STORE_NOT_CONFORMING } from "../../lib/gate/index.js";
import {
  assertPresent,
  bootStore,
  catchRejection,
  countLoads,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_NOT_CONFORMING_TTL,
  DOCUMENTS_QUERY,
  DOCUMENTS_TTL,
} from "../index.js";

describe.each([{ incremental: true }, { incremental: false }])(
  "a call aborted before graphql starts (incremental: $incremental)",
  ({ incremental }) => {
    it("rejects with the reason of the signal and loads nothing", async () => {
      const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental });
      const controller = new AbortController();
      controller.abort();
      const { context, counted } = countLoads(api.createContext(store));

      const error = await catchRejection(
        executeLocal({
          schema: api.schema,
          source: DOCUMENTS_QUERY,
          contextValue: context,
          abortSignal: controller.signal,
        }),
      );

      expect(controller.signal.aborted).toBe(true);
      expect(error).toBe(controller.signal.reason);
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe("AbortError");
      expect(counted.loads).toBe(0);
    });

    it("rejects with the reason the caller gave", async () => {
      const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental });
      const reason = new Error("the page was left");
      const controller = new AbortController();
      controller.abort(reason);

      const error = await catchRejection(
        executeLocal({
          schema: api.schema,
          source: DOCUMENTS_QUERY,
          contextValue: api.createContext(store),
          abortSignal: controller.signal,
        }),
      );

      expect(error).toBe(reason);
    });

    it("rejects an operation that reads no data too", async () => {
      const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental });
      const controller = new AbortController();
      controller.abort();

      const error = await catchRejection(
        executeLocal({
          schema: api.schema,
          source: "{ __typename }",
          contextValue: api.createContext(store),
          abortSignal: controller.signal,
        }),
      );

      expect(error).toBe(controller.signal.reason);
    });
  },
);

describe.each([{ incremental: true }, { incremental: false }])(
  "a call aborted while graphql executes (incremental: $incremental)",
  ({ incremental }) => {
    it("rejects with graphql's error, whose cause is the reason of the signal", async () => {
      const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental });
      const controller = new AbortController();
      const { context, counted } = countLoads(
        api.createContext(store),
        (call) => {
          if (call === 1) {
            controller.abort();
          }
        },
      );

      const error = await catchRejection(
        executeLocal({
          schema: api.schema,
          source: DOCUMENTS_QUERY,
          contextValue: context,
          abortSignal: controller.signal,
        }),
      );

      expect(controller.signal.aborted).toBe(true);
      expect(error).toBeInstanceOf(AbortedGraphQLExecutionError);
      expect((error as Error).cause).toBe(controller.signal.reason);
      // The loads graphql had already reached still follow the abort.
      expect(counted.loads).toBe(DOCUMENTS_INITIAL_LOADS);
    });

    it("carries the reason the caller gave as its cause and its message", async () => {
      const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental });
      const reason = new Error("the page was left");
      const controller = new AbortController();
      const { context } = countLoads(api.createContext(store), (call) => {
        if (call === 1) {
          controller.abort(reason);
        }
      });

      const error = await catchRejection(
        executeLocal({
          schema: api.schema,
          source: DOCUMENTS_QUERY,
          contextValue: context,
          abortSignal: controller.signal,
        }),
      );

      expect(error).toBeInstanceOf(AbortedGraphQLExecutionError);
      expect((error as Error).cause).toBe(reason);
      expect((error as Error).message).toBe("the page was left");
    });
  },
);

describe("what an aborted signal does not cancel", () => {
  const createAbortedSignal = () => {
    const controller = new AbortController();
    controller.abort();
    return controller.signal;
  };

  it("answers the syntax error of a document that does not parse", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: "{ docs",
      contextValue: api.createContext(store),
      abortSignal: createAbortedSignal(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors?.[0]?.message).toContain("Syntax Error");
  });

  it("answers the errors of a document the schema does not validate", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: "{ nothingOfThatName }",
      contextValue: api.createContext(store),
      abortSignal: createAbortedSignal(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors?.[0]?.message).toContain(
      'Cannot query field "nothingOfThatName"',
    );
  });

  it("answers the refusal of a store that does not conform", async () => {
    const { store, api } = await bootStore(DOCUMENTS_NOT_CONFORMING_TTL, {
      incremental: true,
      validation: "enforce",
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: DOCUMENTS_QUERY,
      contextValue: api.createContext(store),
      abortSignal: createAbortedSignal(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe(STORE_NOT_CONFORMING);
  });

  it("waits for a store that is still loading, then rejects with the reason", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
    });
    const loading = Promise.withResolvers<Store>();
    const signal = createAbortedSignal();
    let settled = false;

    const call = executeLocal({
      schema: api.schema,
      source: DOCUMENTS_QUERY,
      contextValue: api.createContext(loading.promise),
      abortSignal: signal,
    }).finally(() => {
      settled = true;
    });
    const rejection = catchRejection(call);
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    loading.resolve(store);

    expect(await rejection).toBe(signal.reason);
  });
});

describe("a store that enforces its shapes and conforms, aborted", () => {
  const run = async (abortAtLoad: number) => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
      validation: "enforce",
    });
    const controller = new AbortController();
    const { context } = countLoads(api.createContext(store), (call) => {
      if (call === abortAtLoad) {
        controller.abort();
      }
    });
    const error = await catchRejection(
      executeLocal({
        schema: api.schema,
        source: DOCUMENTS_DEFERRED_QUERY,
        contextValue: context,
        abortSignal: controller.signal,
      }),
    );
    return { controller, error };
  };

  it("rejects with graphql's error while the initial result is produced", async () => {
    const { controller, error } = await run(1);

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBeInstanceOf(AbortedGraphQLExecutionError);
  });

  it("rejects with the reason while the deferred payloads are drained", async () => {
    const { controller, error } = await run(DOCUMENTS_INITIAL_LOADS + 1);

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
  });

  it("answers the whole result when the signal never aborts", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
      validation: "enforce",
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: DOCUMENTS_DEFERRED_QUERY,
      contextValue: api.createContext(store),
      abortSignal: new AbortController().signal,
    })) as ExecutionResult;

    expect(result.errors).toBeUndefined();
    const docs = result.data?.docs as {
      edges: { node: { title: string } }[];
    };
    const first = docs.edges[0];
    assertPresent(first, "the first document");
    expect(first.node.title).toBe("One");
  });
});
