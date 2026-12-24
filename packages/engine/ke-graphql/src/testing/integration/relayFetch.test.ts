// =============================================================================
// The fetch function for Relay that the documentation shows, run over a
// compiled schema and a live store: what it delivers, and what it does when
// Relay unsubscribes. This package does not install Relay, so `Observable` is
// replaced by the least that the function uses. The replacement passes on what
// is delivered after an unsubscription, which Relay's own would discard.
// =============================================================================

import { describe, expect, it, vi } from "vitest";
import createFetch from "../../../examples/relay/createFetch.js";
import type { RelayLegacyPayload } from "../../lib/execution/index.js";
import {
  bootStore,
  countLoads,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_INITIAL_LOADS,
  DOCUMENTS_QUERY,
  DOCUMENTS_TTL,
} from "../index.js";

vi.mock("relay-runtime", () => ({
  Observable: {
    create: (source: (sink: unknown) => () => void) => ({
      subscribe: (sink: unknown) => ({ unsubscribe: source(sink) }),
    }),
  },
}));

interface Observer {
  next: (payload: RelayLegacyPayload) => void;
  error: (error: Error) => void;
  complete: () => void;
}

/**
 * Fetches `text` as Relay does and notes what the function sends. It
 * unsubscribes on the payload `unsubscribeAt`, or at once when that is 0.
 */
const fetchOperation = async (text: string | null, unsubscribeAt?: number) => {
  const { store, api } = await bootStore(DOCUMENTS_TTL, { incremental: true });
  const { context, counted } = countLoads(api.createContext(store));
  const payloads: RelayLegacyPayload[] = [];
  const errors: Error[] = [];
  let completions = 0;
  const observable = createFetch(api.schema, () => context)(
    { name: "Documents", text },
    {},
  ) as unknown as {
    subscribe: (observer: Observer) => { unsubscribe: () => void };
  };
  const settled = Promise.withResolvers<void>();
  const subscription = observable.subscribe({
    next: (payload) => {
      payloads.push(payload);
      if (payloads.length === unsubscribeAt) {
        subscription.unsubscribe();
        settled.resolve();
      }
    },
    error: (error) => {
      errors.push(error);
      settled.resolve();
    },
    complete: () => {
      completions += 1;
      settled.resolve();
    },
  });
  if (unsubscribeAt === 0) {
    subscription.unsubscribe();
    settled.resolve();
  }
  await settled.promise;
  // Whatever the function would still send follows within this wait: the store
  // answers in memory.
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { payloads, errors, completions, counted };
};

describe("the documented fetch function for Relay", () => {
  it.each([
    { operation: "plain", text: DOCUMENTS_QUERY, count: 1 },
    { operation: "deferred", text: DOCUMENTS_DEFERRED_QUERY, count: 4 },
  ])(
    "delivers the payloads of a $operation operation, then completes",
    async ({ text, count }) => {
      const { payloads, errors, completions } = await fetchOperation(text);

      expect(payloads).toHaveLength(count);
      expect(payloads.at(-1)?.extensions?.is_final).toBe(true);
      expect(errors).toEqual([]);
      expect(completions).toBe(1);
    },
  );

  it.each([1, 3])(
    "sends nothing more once Relay unsubscribes on payload %i",
    async (unsubscribeAt) => {
      const { payloads, errors, completions } = await fetchOperation(
        DOCUMENTS_DEFERRED_QUERY,
        unsubscribeAt,
      );

      expect(payloads).toHaveLength(unsubscribeAt);
      expect(errors).toEqual([]);
      expect(completions).toBe(0);
    },
  );

  it("sends nothing, and stops the execution, when Relay unsubscribes at once", async () => {
    const { payloads, errors, completions, counted } = await fetchOperation(
      DOCUMENTS_DEFERRED_QUERY,
      0,
    );

    expect(payloads).toEqual([]);
    expect(errors).toEqual([]);
    expect(completions).toBe(0);
    expect(counted.loads).toBeLessThanOrEqual(DOCUMENTS_INITIAL_LOADS);
  });

  it("reports an operation without a text as an error that names it", async () => {
    const { payloads, errors, completions } = await fetchOperation(null);

    expect(payloads).toEqual([]);
    expect(errors.map(({ message }) => message)).toEqual([
      "The operation Documents has no text.",
    ]);
    expect(completions).toBe(0);
  });
});
