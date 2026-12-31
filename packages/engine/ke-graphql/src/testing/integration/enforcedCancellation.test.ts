// =============================================================================
// Cancelling a deferred operation over a store that enforces its shapes, at
// the one moment graphql rejects nothing: after the initial result, before
// executeLocal reads the first of the later payloads. graphql's executor is
// wrapped to abort there, so the moment does not depend on timing.
// =============================================================================

import { experimentalExecuteIncrementally } from "graphql";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeLocal } from "../../lib/execution/index.js";
import {
  bootStore,
  catchRejection,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_TTL,
} from "../index.js";

vi.mock("graphql", async (importOriginal) => {
  const graphql = await importOriginal<typeof import("graphql")>();
  return {
    ...graphql,
    experimentalExecuteIncrementally: vi.fn(
      graphql.experimentalExecuteIncrementally,
    ),
  };
});

const { experimentalExecuteIncrementally: executeIncrementally } =
  await vi.importActual<typeof import("graphql")>("graphql");

afterEach(() => {
  vi.mocked(experimentalExecuteIncrementally).mockImplementation(
    executeIncrementally,
  );
});

describe("a store that enforces its shapes, aborted between the initial result and the drain", () => {
  /**
   * Executes the deferred operation with a signal that `abort` aborts once
   * graphql has answered the initial result. A turn of the event loop later
   * graphql has ended the stream, with no read to reject.
   */
  const run = async (abort: (controller: AbortController) => void) => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
      validation: "enforce",
    });
    const controller = new AbortController();
    vi.mocked(experimentalExecuteIncrementally).mockImplementation(
      async (args) => {
        const result = await executeIncrementally(args);
        abort(controller);
        await new Promise((resolve) => setImmediate(resolve));
        return result;
      },
    );
    const settled = executeLocal({
      schema: api.schema,
      source: DOCUMENTS_DEFERRED_QUERY,
      contextValue: api.createContext(store),
      abortSignal: controller.signal,
    });
    return { controller, settled };
  };

  it("rejects with the reason of the signal, and answers no part of the data", async () => {
    const { controller, settled } = await run((controller) =>
      controller.abort(),
    );

    const error = await catchRejection(settled);

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
  });

  it("answers the whole result when nothing aborts there", async () => {
    const { settled } = await run(() => {});

    const result = await settled;

    expect(result).not.toHaveProperty("initialResult");
    expect(result).toHaveProperty("data.docs");
  });
});
