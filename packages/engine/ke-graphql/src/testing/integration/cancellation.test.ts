// =============================================================================
// Cancelling a local execution with an abort signal, through a compiled
// schema and a live store: how the call settles when the signal aborts before
// graphql starts, while it executes, after the initial result of a deferred
// operation and after the last payload, which steps the signal does not
// reach, and what a consumer of the payloads for Relay receives after it
// aborted.
// =============================================================================

import {
  createStore,
  DEFINITIONS_GRAPH,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import { AbortedGraphQLExecutionError, type ExecutionResult } from "graphql";
import { describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import {
  adaptToRelayPayloads,
  executeLocal,
  isIncrementalResults,
} from "../../lib/execution/index.js";
import { STORE_NOT_CONFORMING } from "../../lib/gate/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import { assertPresent } from "../index.js";

const DEFINITIONS = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:Doc a owl:Class .
ex:Author a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Author ; rdfs:range xsd:string .
ex:author a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Author .

ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] .
`;
const GOOD = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" ; ex:author ex:a1 .
ex:d2 a ex:Doc ; ex:title "Two" .
ex:d3 a ex:Doc ; ex:title "Three" ; ex:author ex:a2 .
ex:a1 a ex:Author ; ex:name "Ann" .
ex:a2 a ex:Author ; ex:name "Bob" .
`;
const BROKEN = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" .
ex:d2 a ex:Doc .
`;

const LIST = "{ docs { edges { node { uri title } } } }";
// The three documents are loaded for the initial result; the two authors are
// loaded while the deferred fragments are produced.
const DEFERRED = `{
  docs { edges { node {
    uri
    ... @defer(label: "rest") { title authors { edges { node { name } } } }
  } } }
}`;
const DOCUMENT_LOADS = 3;

/** A store with `ttl` in its definitions graph, and the schema compiled from it. */
const boot = async (
  ttl: string,
  options: { incremental: boolean; validation?: ValidationMode },
) => {
  const store = await createStore({
    sources: [{ content: ttl, graph: DEFINITIONS_GRAPH }],
    validation: options.validation,
  });
  const api = await compile(store, { incremental: options.incremental });
  return { store, api };
};

/**
 * A context whose entity loader calls `onLoad` with the number of the call
 * before it loads: the place from which a test aborts while graphql executes.
 */
const countLoads = (
  context: CompilerContext,
  onLoad: (call: number) => void = () => {},
) => {
  const counted = { loads: 0 };
  const load = context.entityLoader.load.bind(context.entityLoader);
  context.entityLoader.load = (key) => {
    counted.loads += 1;
    onLoad(counted.loads);
    return load(key);
  };
  return { context, counted };
};

/** The rejection of `promise`. */
const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("the promise did not reject");
};

describe.each([{ incremental: true }, { incremental: false }])(
  "a call aborted before graphql starts (incremental: $incremental)",
  ({ incremental }) => {
    it("rejects with the reason of the signal and loads nothing", async () => {
      const { store, api } = await boot(GOOD, { incremental });
      const controller = new AbortController();
      controller.abort();
      const { context, counted } = countLoads(api.createContext(store));

      const error = await rejectionOf(
        executeLocal({
          schema: api.schema,
          source: LIST,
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
      const { store, api } = await boot(GOOD, { incremental });
      const reason = new Error("the page was left");
      const controller = new AbortController();
      controller.abort(reason);

      const error = await rejectionOf(
        executeLocal({
          schema: api.schema,
          source: LIST,
          contextValue: api.createContext(store),
          abortSignal: controller.signal,
        }),
      );

      expect(error).toBe(reason);
    });

    it("rejects an operation that reads no data too", async () => {
      const { store, api } = await boot(GOOD, { incremental });
      const controller = new AbortController();
      controller.abort();

      const error = await rejectionOf(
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
      const { store, api } = await boot(GOOD, { incremental });
      const controller = new AbortController();
      const { context, counted } = countLoads(
        api.createContext(store),
        (call) => {
          if (call === 1) {
            controller.abort();
          }
        },
      );

      const error = await rejectionOf(
        executeLocal({
          schema: api.schema,
          source: LIST,
          contextValue: context,
          abortSignal: controller.signal,
        }),
      );

      expect(controller.signal.aborted).toBe(true);
      expect(error).toBeInstanceOf(AbortedGraphQLExecutionError);
      expect((error as Error).cause).toBe(controller.signal.reason);
      // The loads graphql had already reached still follow the abort.
      expect(counted.loads).toBe(DOCUMENT_LOADS);
    });

    it("carries the reason the caller gave as its cause and its message", async () => {
      const { store, api } = await boot(GOOD, { incremental });
      const reason = new Error("the page was left");
      const controller = new AbortController();
      const { context } = countLoads(api.createContext(store), (call) => {
        if (call === 1) {
          controller.abort(reason);
        }
      });

      const error = await rejectionOf(
        executeLocal({
          schema: api.schema,
          source: LIST,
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

describe("a deferred operation aborted after its initial result", () => {
  const start = async (abortAtLoad?: number) => {
    const { store, api } = await boot(GOOD, { incremental: true });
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
      source: DEFERRED,
      contextValue: context,
      abortSignal: controller.signal,
    });
    if (!isIncrementalResults(execution)) {
      throw new Error("the operation did not defer");
    }
    return { controller, counted, execution };
  };

  it("rejects the next read of the stream with the reason, then ends the stream", async () => {
    const { controller, execution } = await start();
    expect(execution.initialResult.hasNext).toBe(true);
    controller.abort();

    const error = await rejectionOf(execution.subsequentResults.next());

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
    expect(await execution.subsequentResults.next()).toEqual({
      done: true,
      value: undefined,
    });
  });

  it("rejects the read that was waiting when a deferred load aborts", async () => {
    const { controller, counted, execution } = await start(DOCUMENT_LOADS + 1);
    // The initial result was answered before any author was loaded.
    expect(counted.loads).toBe(DOCUMENT_LOADS);
    expect(controller.signal.aborted).toBe(false);

    const error = await rejectionOf(execution.subsequentResults.next());

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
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
    const { store, api } = await boot(GOOD, { incremental: true });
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
        source: options.source ?? DEFERRED,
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
    const plain = await consume({ source: LIST });

    expect(deferred.error).toBeUndefined();
    expect(deferred.arrivedAfterAbort).toEqual([false, false, false, false]);
    expect(plain.error).toBeUndefined();
    expect(plain.arrivedAfterAbort).toEqual([false]);
  });

  it.each([
    { operation: "plain", source: LIST },
    { operation: "deferred", source: DEFERRED },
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
    { operation: "plain", source: LIST },
    { operation: "deferred", source: DEFERRED },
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
      abortAtLoad: DOCUMENT_LOADS + 1,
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

describe("what an aborted signal does not cancel", () => {
  const aborted = () => {
    const controller = new AbortController();
    controller.abort();
    return controller.signal;
  };

  it("answers the syntax error of a document that does not parse", async () => {
    const { store, api } = await boot(GOOD, { incremental: true });

    const result = (await executeLocal({
      schema: api.schema,
      source: "{ docs",
      contextValue: api.createContext(store),
      abortSignal: aborted(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors?.[0]?.message).toContain("Syntax Error");
  });

  it("answers the errors of a document the schema does not validate", async () => {
    const { store, api } = await boot(GOOD, { incremental: true });

    const result = (await executeLocal({
      schema: api.schema,
      source: "{ nothingOfThatName }",
      contextValue: api.createContext(store),
      abortSignal: aborted(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors?.[0]?.message).toContain(
      'Cannot query field "nothingOfThatName"',
    );
  });

  it("answers the refusal of a store that does not conform", async () => {
    const { store, api } = await boot(BROKEN, {
      incremental: true,
      validation: "enforce",
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: LIST,
      contextValue: api.createContext(store),
      abortSignal: aborted(),
    })) as ExecutionResult;

    expect(result.data).toBeUndefined();
    expect(result.errors).toHaveLength(1);
    expect(result.errors?.[0]?.extensions?.code).toBe(STORE_NOT_CONFORMING);
  });

  it("waits for a store that is still loading, then rejects with the reason", async () => {
    const { store, api } = await boot(GOOD, { incremental: true });
    const loading = Promise.withResolvers<Store>();
    const signal = aborted();
    let settled = false;

    const call = executeLocal({
      schema: api.schema,
      source: LIST,
      contextValue: api.createContext(loading.promise),
      abortSignal: signal,
    }).finally(() => {
      settled = true;
    });
    const rejection = rejectionOf(call);
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    loading.resolve(store);

    expect(await rejection).toBe(signal.reason);
  });
});

describe("a store that enforces its shapes and conforms, aborted", () => {
  const run = async (abortAtLoad: number) => {
    const { store, api } = await boot(GOOD, {
      incremental: true,
      validation: "enforce",
    });
    const controller = new AbortController();
    const { context } = countLoads(api.createContext(store), (call) => {
      if (call === abortAtLoad) {
        controller.abort();
      }
    });
    const error = await rejectionOf(
      executeLocal({
        schema: api.schema,
        source: DEFERRED,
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
    const { controller, error } = await run(DOCUMENT_LOADS + 1);

    expect(controller.signal.aborted).toBe(true);
    expect(error).toBe(controller.signal.reason);
  });

  it("answers the whole result when the signal never aborts", async () => {
    const { store, api } = await boot(GOOD, {
      incremental: true,
      validation: "enforce",
    });

    const result = (await executeLocal({
      schema: api.schema,
      source: DEFERRED,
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
