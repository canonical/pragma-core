// =============================================================================
// The payloads for Relay, translated from results written by hand: each branch
// of graphql v17's payload shape (pending/incremental/completed). It is one
// long file because the cases are that one list of branches: divided, a missing
// branch would be harder to see.
// =============================================================================

import { buildSchema, GraphQLError, parse } from "graphql";
import { describe, expect, it, vi } from "vitest";
import { collectAll, craftIncrementalResults } from "../../testing/index.js";
import { adaptToRelayPayloads } from "./adaptToRelayPayloads.js";
import type {
  IncrementalResults,
  SubsequentIncrementalResult,
} from "./types.js";

describe("adaptToRelayPayloads (crafted plain results)", () => {
  it("yields one final payload with the data for a result that has only data", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads({ data: { node: { name: "x" } }, errors: [] }),
    );
    expect(payloads).toEqual([
      { data: { node: { name: "x" } }, extensions: { is_final: true } },
    ]);
    expect(Object.keys(payloads[0] ?? {})).toEqual(["data", "extensions"]);
  });

  it("yields one payload without a data member for a result that has only errors", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads({
        errors: [new GraphQLError("refused", { extensions: { code: "NO" } })],
      }),
    );
    expect(payloads).toEqual([
      {
        errors: [{ message: "refused", extensions: { code: "NO" } }],
        extensions: { is_final: true },
      },
    ]);
    expect(Object.keys(payloads[0] ?? {})).toEqual(["errors", "extensions"]);
    expect(payloads[0]?.errors?.[0]).not.toBeInstanceOf(GraphQLError);
  });

  it("keeps null data, the errors and the extensions of a result that has them", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads({
        data: null,
        errors: [new GraphQLError("failed", { path: ["node"] })],
        extensions: { took: 3 },
      }),
    );
    expect(payloads).toEqual([
      {
        data: null,
        errors: [{ message: "failed", path: ["node"] }],
        extensions: { took: 3, is_final: true },
      },
    ]);
  });
});

describe("adaptToRelayPayloads (crafted payloads)", () => {
  it("emits the initial payload with errors, then a labelled deferred payload with is_final", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: { name: "x" } },
            errors: [new GraphQLError("warn")],
            pending: [{ id: "0", path: ["node"], label: "frag" }],
          },
          {
            incremental: [{ id: "0", data: { extra: "y" } }],
            completed: [{ id: "0" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads[0]?.path).toBeUndefined();
    expect(payloads[0]?.errors).toHaveLength(1);
    const last = payloads[payloads.length - 1];
    expect(last?.path).toEqual(["node"]);
    expect(last?.label).toBe("frag");
    expect(last?.data).toEqual({ name: "x", extra: "y" });
    expect(last?.extensions?.is_final).toBe(true);
  });

  it("yields each GraphQLError as the plain object of its toJSON, and any other error as given", async () => {
    const located = new GraphQLError("located", {
      path: ["node", "name"],
      extensions: { code: "CODE" },
    });
    const formatted = { message: "already formatted" };
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: {} },
            errors: [located],
            pending: [
              { id: "0", path: ["node"] },
              { id: "1", path: ["other"] },
            ],
          },
          {
            incremental: [
              { id: "0", data: { extra: "y" }, errors: [located, formatted] },
            ],
            completed: [{ id: "0" }, { id: "1", errors: [located, formatted] }],
            hasNext: false,
          },
        ),
      ),
    );
    const plain = {
      message: "located",
      path: ["node", "name"],
      extensions: { code: "CODE" },
    };
    expect(payloads).toHaveLength(3);
    const [initial, ...later] = payloads;
    expect(initial?.errors).toEqual([plain]);
    expect(initial?.errors?.[0]).not.toBeInstanceOf(GraphQLError);
    for (const payload of later) {
      expect(payload.errors).toEqual([plain, formatted]);
      expect(payload.errors?.[0]).not.toBeInstanceOf(GraphQLError);
      expect(payload.errors?.[1]).toBe(formatted);
    }
  });

  it("indexes streamed items from the initial array length and flushes while hasNext", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          // No label on this pending → the label-omitting branches run.
          { data: { list: ["a"] }, pending: [{ id: "1", path: ["list"] }] },
          { incremental: [{ id: "1", items: ["b", "c"] }], hasNext: true },
          {
            incremental: [{ id: "1", items: ["d"] }],
            completed: [{ id: "1" }],
            hasNext: false,
          },
        ),
      ),
    );
    const streamed = payloads.slice(1);
    // initial array length is 1, so the first streamed item is index 1.
    expect(streamed.map((p) => p.path)).toEqual([
      ["list", 1],
      ["list", 2],
      ["list", 3],
    ]);
    expect(streamed.every((p) => p.label === undefined)).toBe(true);
    expect(streamed[streamed.length - 1]?.extensions?.is_final).toBe(true);
  });

  it("yields the error of a streamed item with that item, as a plain object", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { data: { list: ["a"] }, pending: [{ id: "1", path: ["list"] }] },
          {
            incremental: [
              {
                id: "1",
                items: ["b", null, "d"],
                errors: [new GraphQLError("failed", { path: ["list", 2] })],
              },
            ],
            completed: [{ id: "1" }],
            hasNext: false,
          },
        ),
      ),
    );

    expect(payloads.slice(1)).toEqual([
      { data: "b", path: ["list", 1] },
      {
        data: null,
        path: ["list", 2],
        errors: [{ message: "failed", path: ["list", 2] }],
      },
      { data: "d", path: ["list", 3], extensions: { is_final: true } },
    ]);
    expect(payloads[2]?.errors?.[0]).not.toBeInstanceOf(GraphQLError);
  });

  it.each([
    { names: "no path", error: { message: "masked" } },
    {
      names: "an item before the group",
      error: { message: "failed", path: ["list", 0] },
    },
    {
      names: "an item after the group",
      error: { message: "failed", path: ["list", 9] },
    },
  ])(
    "yields a streamed error that names $names with the last item of its group",
    async ({ error }) => {
      const payloads = await collectAll(
        adaptToRelayPayloads(
          craftIncrementalResults(
            { data: { list: ["a"] }, pending: [{ id: "1", path: ["list"] }] },
            {
              incremental: [{ id: "1", items: ["b", "c"], errors: [error] }],
              completed: [{ id: "1" }],
              hasNext: false,
            },
          ),
        ),
      );

      expect(payloads.map((payload) => payload.errors)).toEqual([
        undefined,
        undefined,
        [error],
      ]);
    },
  );

  it("translates a completed-only error, keeping path/label", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: { name: "x" } },
            pending: [{ id: "0", path: ["node"], label: "bad" }],
          },
          {
            completed: [{ id: "0", errors: [{ message: "fragment failed" }] }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads.slice(1)).toEqual([
      {
        data: null,
        path: ["node"],
        label: "bad",
        errors: [{ message: "fragment failed" }],
        extensions: { is_final: true },
      },
    ]);
  });

  it("yields what is known at the path of a fragment whose entry has null data", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: { name: "x" } },
            pending: [{ id: "0", path: ["node"], label: "ok" }],
          },
          {
            incremental: [{ id: "0", data: null }],
            completed: [{ id: "0" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads[1]?.data).toEqual({ name: "x" });
  });

  it("flushes more than one trailing payload and marks only the last is_final", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { a: {}, b: {} },
            pending: [
              { id: "0", path: ["a"] },
              { id: "1", path: ["b"] },
            ],
          },
          {
            incremental: [
              { id: "0", data: { x: 1 } },
              { id: "1", data: { y: 2 } },
            ],
            completed: [{ id: "0" }, { id: "1" }],
            hasNext: false,
          },
        ),
      ),
    );
    const trailing = payloads.slice(1);
    expect(trailing).toHaveLength(2);
    expect(trailing[0]?.extensions?.is_final).toBeUndefined();
    expect(trailing[1]?.extensions?.is_final).toBe(true);
  });

  it("yields none of several trailing payloads after an abort on the first of them", async () => {
    const controller = new AbortController();
    const result = craftIncrementalResults(
      {
        data: { a: {}, b: {}, c: {} },
        pending: [
          { id: "0", path: ["a"] },
          { id: "1", path: ["b"] },
          { id: "2", path: ["c"] },
        ],
      },
      {
        completed: [{ id: "0" }, { id: "1" }, { id: "2" }],
        hasNext: false,
      },
    );
    const payloads = adaptToRelayPayloads(result, {
      signal: controller.signal,
    });
    await payloads.next();
    expect((await payloads.next()).value).toEqual({ data: {}, path: ["a"] });
    controller.abort(new Error("gone"));

    await expect(payloads.next()).rejects.toThrow("gone");
  });

  it("emits a synthetic is_final payload when everything was flushed before the final notice", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { data: { node: {} }, pending: [{ id: "0", path: ["node"] }] },
          // Flushed during hasNext: true …
          {
            incremental: [{ id: "0", data: { x: 1 } }],
            completed: [{ id: "0" }],
            hasNext: true,
          },
          // … the final payload carries nothing.
          { hasNext: false },
        ),
      ),
    );
    const last = payloads[payloads.length - 1];
    expect(last?.data).toBeNull();
    expect(last?.extensions?.is_final).toBe(true);
    // The flushed deferred payload came before the synthetic final.
    expect(payloads.some((p) => p.path?.[0] === "node")).toBe(true);
  });

  it("seeds the stream index at 0 when the initial result has no data and the path is absent", async () => {
    // initialResult.data is undefined → the `?? null` default and the
    // read of an absent path both run; index starts at 0.
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { pending: [{ id: "1", path: ["missing"] }] },
          {
            incremental: [{ id: "1", items: ["only"] }],
            completed: [{ id: "1" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads[0]?.data).toBeNull();
    const streamed = payloads.slice(1);
    expect(streamed[0]?.path).toEqual(["missing", 0]);
  });

  it("seeds the stream index at 0 when the path leads to a non-array value", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { box: { notAList: true } },
            pending: [{ id: "1", path: ["box"] }],
          },
          {
            incremental: [{ id: "1", items: ["x"] }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads.slice(1)[0]?.path).toEqual(["box", 0]);
  });

  it("skips incremental entries whose id has no pending announcement", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { data: { node: {} } },
          {
            incremental: [{ id: "ghost", data: { ignored: true } }],
            hasNext: false,
          },
        ),
      ),
    );
    // Only the initial payload plus the synthetic is_final; nothing buffered.
    const last = payloads[payloads.length - 1];
    expect(last?.extensions?.is_final).toBe(true);
    expect(
      payloads.some((p) => (p.data as { ignored?: boolean })?.ignored),
    ).toBe(false);
  });

  it("honors a pending announced in a subsequent payload, with labelled items and per-entry errors", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { data: { feed: [{ id: "seed" }] } },
          // Both pendings arrive in this subsequent payload, not in the
          // initial result — the subsequent-pending loop registers them.
          {
            pending: [
              { id: "9", path: ["feed"], label: "stream" },
              { id: "10", path: ["feed", 0], label: "fragment" },
            ],
            incremental: [
              { id: "9", items: ["one"], errors: [{ message: "item warn" }] },
            ],
            hasNext: true,
          },
          {
            incremental: [
              {
                id: "10",
                data: { tail: 1 },
                errors: [{ message: "frag warn" }],
              },
            ],
            completed: [{ id: "9" }, { id: "10" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads.map((p) => p.label)).toEqual([
      undefined,
      "stream",
      "fragment",
    ]);
    // Each payload carried the errors of its entry through.
    const messages = payloads.flatMap((p) => p.errors ?? []);
    expect(messages).toEqual([
      { message: "item warn" },
      { message: "frag warn" },
    ]);
    expect(payloads[1]?.path).toEqual(["feed", 1]);
    expect(payloads[2]?.data).toEqual({ id: "seed", tail: 1 });
  });

  it("yields an error once, with the fragment graphql names for it, when that one completes later", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: { tier: {} } },
            pending: [
              { id: "0", path: ["node"], label: "outer" },
              { id: "1", path: ["node", "tier"], label: "inner" },
            ],
          },
          {
            incremental: [
              { id: "1", data: { b: null }, errors: [{ message: "failed" }] },
            ],
            completed: [{ id: "0" }],
            hasNext: true,
          },
          { completed: [{ id: "1" }], hasNext: false },
        ),
      ),
    );
    expect(payloads.slice(1)).toEqual([
      { data: { tier: { b: null } }, path: ["node"], label: "outer" },
      {
        data: { b: null },
        path: ["node", "tier"],
        label: "inner",
        errors: [{ message: "failed" }],
        extensions: { is_final: true },
      },
    ]);
  });

  it("repeats a field that failed when its error has no path to find it by", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: { bad: null } },
            errors: [{ message: "masked" } as GraphQLError],
            pending: [{ id: "0", path: ["node"] }],
          },
          {
            incremental: [{ id: "0", data: { extra: "y" } }],
            completed: [{ id: "0" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads[1]?.data).toEqual({ bad: null, extra: "y" });
  });

  it("yields a fragment before the items of a stream in it, and an item before a fragment in it, when graphql gives them together", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          {
            data: { node: {} },
            pending: [{ id: "0", path: ["node"], label: "outer" }],
          },
          {
            pending: [
              { id: "1", path: ["node", "list"], label: "stream" },
              { id: "2", path: ["node", "list", 0], label: "inner" },
            ],
            incremental: [
              { id: "0", data: { list: [] } },
              { id: "1", items: [{ id: "a" }] },
              { id: "2", data: { late: true } },
            ],
            completed: [{ id: "0" }, { id: "2" }, { id: "1" }],
            hasNext: false,
          },
        ),
      ),
    );
    expect(payloads.map((p) => p.label)).toEqual([
      undefined,
      "outer",
      "stream",
      "inner",
    ]);
  });

  it("emits a completed-error payload without path/label when the id was never announced", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults(
          { data: { node: {} }, pending: [{ id: "0", path: ["node"] }] },
          {
            completed: [
              { id: "0" },
              { id: "unknown", errors: [{ message: "orphan failure" }] },
            ],
            hasNext: false,
          },
        ),
      ),
    );
    const failed = payloads.find((p) => p.errors !== undefined);
    expect(failed?.errors).toHaveLength(1);
    expect(failed?.path).toBeUndefined();
    expect(failed?.label).toBeUndefined();
    expect(payloads).toHaveLength(3);
    expect(payloads.at(-1)?.extensions?.is_final).toBe(true);
  });
});

describe("adaptToRelayPayloads (a crafted operation member)", () => {
  const ADD =
    "Add the arguments the executor was given: { ...results, operation: { schema, document, variableValues, operationName } }.";
  const schema = buildSchema("type Query { a: Boolean b: Boolean }");
  const document = parse("query A { a } query B { b }");
  /** The complete crafted result, with `operation` in place of its own. */
  const craftWith = (operation: unknown): IncrementalResults =>
    ({
      ...craftIncrementalResults(
        { data: {}, hasNext: true },
        { hasNext: false },
      ),
      operation,
    }) as IncrementalResults;

  it("yields the payloads when graphql validates the member", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(craftWith({ schema, document, operationName: "A" })),
    );

    expect(payloads).toEqual([
      { data: {} },
      { data: null, extensions: { is_final: true } },
    ]);
  });

  /** A fragment that adds nothing to the initial result: graphql announces none. */
  const craftUnannounced = (): IncrementalResults =>
    craftWith({
      schema: buildSchema(`
        directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT
        type Query { a: Boolean }
      `),
      document: parse('{ a ... @defer(label: "same") { a } }'),
    });

  it("yields a payload for a fragment of the member that graphql did not announce", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads({
        ...craftUnannounced(),
        initialResult: { data: { a: true }, hasNext: true },
      }),
    );

    expect(payloads).toEqual([
      { data: { a: true } },
      { data: { a: true }, path: [], label: "same" },
      { data: null, extensions: { is_final: true } },
    ]);
  });

  it("yields no payload for such a fragment after an abort on the initial payload", async () => {
    const controller = new AbortController();
    const payloads = adaptToRelayPayloads(
      {
        ...craftUnannounced(),
        initialResult: { data: { a: true }, hasNext: true },
      },
      { signal: controller.signal },
    );
    await payloads.next();
    controller.abort();

    await expect(payloads.next()).rejects.toBe(controller.signal.reason);
  });

  it("throws graphql's reason on the first read for a member it refuses", async () => {
    const read = adaptToRelayPayloads(craftWith({ schema, document })).next();

    await expect(read).rejects.toThrow(
      new Error(
        "adaptToRelayPayloads: the `operation` member of the incremental result is not the operation that was executed: Must provide operation name if query contains multiple operations. Give it the arguments the executor was given: schema, document, variableValues and operationName.",
      ),
    );
  });

  it("throws what graphql throws for a schema that is none, as the cause too", async () => {
    const read = adaptToRelayPayloads(
      craftWith({ schema: {}, document }),
    ).next();

    await expect(read).rejects.toMatchObject({
      message:
        "adaptToRelayPayloads: the `operation` member of the incremental result is not the operation that was executed: Expected {} to be a GraphQL schema. Give it the arguments the executor was given: schema, document, variableValues and operationName.",
      cause: new Error("Expected {} to be a GraphQL schema."),
    });
  });

  it.each([
    {
      lack: "no member",
      operation: undefined,
      missing: "the incremental result has no `operation` member",
    },
    {
      lack: "a member that is null",
      operation: null,
      missing: "the incremental result has no `operation` member",
    },
    {
      lack: "a member without a schema",
      operation: { document },
      missing:
        "the `operation` member of the incremental result has no `schema`",
    },
    {
      lack: "a member without a document",
      operation: { schema },
      missing:
        "the `operation` member of the incremental result has no parsed `document`, as graphql's `parse` returns it",
    },
    {
      lack: "a member whose document is the source text",
      operation: { schema, document: "{ a }" },
      missing:
        "the `operation` member of the incremental result has no parsed `document`, as graphql's `parse` returns it",
    },
  ])("throws on the first read for $lack", async ({ operation, missing }) => {
    const read = adaptToRelayPayloads(craftWith(operation)).next();

    await expect(read).rejects.toThrow(
      new Error(`adaptToRelayPayloads: ${missing}. ${ADD}`),
    );
  });
});

describe("adaptToRelayPayloads (a stream that ends before its last payload)", () => {
  const CUT =
    "adaptToRelayPayloads: the stream of the incremental result ended before its last payload, the one with `hasNext: false`, so the result is not whole. A stream ends so when its execution was aborted, or when its `subsequentResults` was closed with `return()`. Execute the operation again; a caller that aborted on purpose tests `signal.aborted`.";
  /** One of two items arrived, and no payload says `hasNext: false`. */
  const craftCut = () =>
    craftIncrementalResults(
      { data: { items: [] }, pending: [{ id: "0", path: ["items"] }] },
      { incremental: [{ id: "0", items: ["a"] }], hasNext: true },
    );

  it("yields what arrived, then rejects with an error that says so, and marks nothing final", async () => {
    const payloads = adaptToRelayPayloads(craftCut());

    expect((await payloads.next()).value).toEqual({ data: { items: [] } });
    expect((await payloads.next()).value).toEqual({
      data: "a",
      path: ["items", 0],
    });
    await expect(payloads.next()).rejects.toThrow(new Error(CUT));
    expect(await payloads.next()).toEqual({ done: true, value: undefined });
  });

  it("does not take a payload without `hasNext` for the last", async () => {
    const decoded = JSON.parse(
      '{"incremental":[{"id":"0","items":["a"]}]}',
    ) as SubsequentIncrementalResult;
    const payloads = adaptToRelayPayloads(
      craftIncrementalResults(
        { data: { items: [] }, pending: [{ id: "0", path: ["items"] }] },
        decoded,
      ),
    );

    expect((await payloads.next()).value).toEqual({ data: { items: [] } });
    expect((await payloads.next()).value).toEqual({
      data: "a",
      path: ["items", 0],
    });
    await expect(payloads.next()).rejects.toThrow(new Error(CUT));
  });

  it("rejects so with a signal that has not aborted", async () => {
    const payloads = adaptToRelayPayloads(
      craftIncrementalResults({ data: {}, hasNext: true }),
      { signal: new AbortController().signal },
    );
    await payloads.next();

    await expect(payloads.next()).rejects.toThrow(new Error(CUT));
  });

  it("rejects with the reason of a signal that aborts as the stream ends", async () => {
    const reason = new Error("the page was left");
    const controller = new AbortController();
    const result = craftIncrementalResults({ data: {}, hasNext: true });
    const payloads = adaptToRelayPayloads(
      {
        ...result,
        subsequentResults: (async function* () {
          yield { hasNext: true };
          controller.abort(reason);
        })(),
      },
      { signal: controller.signal },
    );
    await payloads.next();

    await expect(payloads.next()).rejects.toBe(reason);
  });

  it("marks final an initial result that says it is the last, with no later payload", async () => {
    const payloads = await collectAll(
      adaptToRelayPayloads(
        craftIncrementalResults({ data: { a: 1 }, hasNext: false }),
      ),
    );

    expect(payloads).toEqual([
      { data: { a: 1 } },
      { data: null, extensions: { is_final: true } },
    ]);
  });
});

describe("adaptToRelayPayloads (closing the stream of the result)", () => {
  const craftWatched = () => {
    const result = craftIncrementalResults(
      { data: {}, hasNext: true },
      { hasNext: false },
    );
    const closed = vi.spyOn(result.subsequentResults, "return");
    return { result, closed };
  };

  it("closes it when the operation member is refused, before any payload", async () => {
    const { result, closed } = craftWatched();
    const read = adaptToRelayPayloads({
      ...result,
      operation: { ...result.operation, operationName: "Absent" },
    }).next();

    await expect(read).rejects.toThrow('Unknown operation named "Absent".');
    expect(closed).toHaveBeenCalledTimes(1);
    expect(await result.subsequentResults.next()).toEqual({
      done: true,
      value: undefined,
    });
  });

  it("closes it when the signal has aborted before the first read", async () => {
    const { result, closed } = craftWatched();
    const controller = new AbortController();
    controller.abort();
    const read = adaptToRelayPayloads(result, {
      signal: controller.signal,
    }).next();

    await expect(read).rejects.toBe(controller.signal.reason);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("closes it when the signal aborts after the initial payload", async () => {
    const { result, closed } = craftWatched();
    const controller = new AbortController();
    const payloads = adaptToRelayPayloads(result, {
      signal: controller.signal,
    });
    await payloads.next();
    controller.abort();

    await expect(payloads.next()).rejects.toBe(controller.signal.reason);
    expect(closed).toHaveBeenCalled();
  });

  it("closes it when the consumer stops after the initial payload", async () => {
    const { result, closed } = craftWatched();
    const payloads = adaptToRelayPayloads(result);
    await payloads.next();
    expect(closed).not.toHaveBeenCalled();

    await payloads.return();

    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("closes it after the last payload", async () => {
    const { result, closed } = craftWatched();

    await collectAll(adaptToRelayPayloads(result));

    expect(closed).toHaveBeenCalled();
  });

  it("does not read the stream of a result whose first read never comes", async () => {
    const { result, closed } = craftWatched();

    adaptToRelayPayloads(result);

    expect(closed).not.toHaveBeenCalled();
  });
});
