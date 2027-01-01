// =============================================================================
// Execution paths: local execution, @defer incremental
// delivery, drain-and-merge, static extraction.
// =============================================================================

import { createTestStore } from "@canonical/ke/testing";
import { GraphQLError, parse } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertData,
  assertPresent,
  craftIncrementalResults,
  DS_REALISTIC_TTL,
  MINIMAL_TTL,
  PREFIXES,
} from "../../testing/index.js";
import { type CompilerResult, compile } from "../compiler/index.js";
import type { CompilerContext } from "../shared/index.js";
import extractStatic from "./extractStatic.js";
import {
  executeLocal,
  isIncrementalResults,
  mergeIncremental,
} from "./incremental.js";
import type { SubsequentIncrementalResult } from "./types.js";

type Cleanup = () => void;
let cleanups: Cleanup[] = [];

afterEach(() => {
  for (const cleanup of cleanups) {
    cleanup();
  }
  cleanups = [];
});

const setup = async (
  ttl: string,
  options: Parameters<typeof compile>[1] = {},
): Promise<{ result: CompilerResult; context: CompilerContext }> => {
  const { store, cleanup } = await createTestStore({ ttl, prefixes: PREFIXES });
  cleanups.push(cleanup);
  const result = await compile(store, options);
  return { result, context: result.createContext(store) };
};

const DEFERRED_QUERY = `
  query ButtonQuery {
    component(uri: "ds:global.component.button") {
      name
      ... DeferredSummary @defer(label: "summary")
    }
  }
  fragment DeferredSummary on Component {
    summary
    tier { name }
  }
`;

const dsOptions = {
  incremental: true,
  mappings: {
    "ds:hasModifierFamily": { graphqlName: "modifierFamilies" },
    "ds:hasSubcomponent": { graphqlName: "subcomponents" },
    "ds:hasProperty": { graphqlName: "properties" },
    "ds:hasModifier": { graphqlName: "modifiers" },
  },
};

describe("executeLocal (in-process execution)", () => {
  it("executes plain documents to a single result", async () => {
    const { result, context } = await setup(MINIMAL_TTL);
    const execution = await executeLocal({
      schema: result.schema,
      source: `{ thing(uri: "ex:widget") { name count } }`,
      contextValue: context,
    });
    expect(isIncrementalResults(execution)).toBe(false);
    if (!isIncrementalResults(execution)) {
      expect(execution.errors).toBeUndefined();
      expect(execution.data?.thing).toEqual({ name: "Widget", count: 42 });
    }
  });

  it("executes plain documents against an incremental schema (v17 forbids execute() there)", async () => {
    const { result, context } = await setup(DS_REALISTIC_TTL, dsOptions);
    const execution = await executeLocal({
      schema: result.schema,
      source: `{ component(uri: "ds:global.component.button") { name } }`,
      contextValue: context,
    });
    expect(isIncrementalResults(execution)).toBe(false);
    if (!isIncrementalResults(execution)) {
      expect(execution.errors).toBeUndefined();
      assertData(execution);
      expect((execution.data.component as Record<string, unknown>).name).toBe(
        "Button",
      );
    }
  });

  it("uses a pre-parsed document and skips its own parse", async () => {
    const { result, context } = await setup(MINIMAL_TTL);
    const document = parse(`{ thing(uri: "ex:widget") { name } }`);
    // The source is deliberately unparseable: if executeLocal honored the
    // document it succeeds; if it re-parsed `source` it would error.
    const execution = await executeLocal({
      schema: result.schema,
      source: "this is not valid graphql",
      document,
      contextValue: context,
    });
    expect(isIncrementalResults(execution)).toBe(false);
    if (!isIncrementalResults(execution)) {
      expect(execution.errors).toBeUndefined();
      expect(execution.data?.thing).toEqual({ name: "Widget" });
    }
  });

  it("returns errors for syntax errors without throwing", async () => {
    const { result, context } = await setup(MINIMAL_TTL);
    const execution = await executeLocal({
      schema: result.schema,
      source: "{ not valid graphql",
      contextValue: context,
    });
    expect(isIncrementalResults(execution)).toBe(false);
    if (!isIncrementalResults(execution)) {
      expect(execution.errors?.length).toBeGreaterThan(0);
    }
  });

  it("produces incremental results for @defer documents", async () => {
    const { result, context } = await setup(DS_REALISTIC_TTL, dsOptions);
    const execution = await executeLocal({
      schema: result.schema,
      source: DEFERRED_QUERY,
      contextValue: context,
    });
    expect(isIncrementalResults(execution)).toBe(true);
    if (isIncrementalResults(execution)) {
      const merged = await mergeIncremental(execution);
      expect(merged.errors).toBeUndefined();
      const component = merged.data?.component as Record<string, unknown>;
      expect(component.name).toBe("Button");
      expect(component.summary).toBe("Primary action trigger.");
      expect((component.tier as { name: string }).name).toBe("global");
    }
  });

  it("gives an incremental result its operation, without the context or the signal", async () => {
    const { result, context } = await setup(DS_REALISTIC_TTL, dsOptions);
    const document = parse(DEFERRED_QUERY);
    const variableValues = {};
    const execution = await executeLocal({
      schema: result.schema,
      source: DEFERRED_QUERY,
      document,
      operationName: "ButtonQuery",
      variableValues,
      contextValue: context,
      abortSignal: new AbortController().signal,
    });

    expect(Object.keys(execution).sort()).toEqual([
      "initialResult",
      "operation",
      "subsequentResults",
    ]);
    if (!isIncrementalResults(execution)) {
      throw new Error("the operation did not defer");
    }
    expect(Object.keys(execution.operation).sort()).toEqual([
      "document",
      "operationName",
      "schema",
      "variableValues",
    ]);
    expect(execution.operation.schema).toBe(result.schema);
    expect(execution.operation.document).toBe(document);
    expect(execution.operation.variableValues).toBe(variableValues);
    expect(execution.operation.operationName).toBe("ButtonQuery");
  });

  it("gives a plain result of a schema with @defer no operation", async () => {
    const { result, context } = await setup(DS_REALISTIC_TTL, dsOptions);
    const execution = await executeLocal({
      schema: result.schema,
      source: `{ component(uri: "ds:global.component.button") { name } }`,
      contextValue: context,
    });

    expect(Object.keys(execution)).toEqual(["data"]);
  });
});

// ---------------------------------------------------------------------------
// Unit-level coverage of the merge branches, driven by hand-crafted
// v17 incremental payloads (the 2023 pending/incremental/completed shape).
// ---------------------------------------------------------------------------

describe("mergeIncremental (crafted payloads)", () => {
  it("merges deferred-fragment data into the initial tree", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults(
        {
          data: { node: { name: "x" } },
          pending: [{ id: "0", path: ["node"], label: "frag" }],
        },
        {
          incremental: [{ id: "0", data: { extra: "y" } }],
          completed: [{ id: "0" }],
          hasNext: false,
        },
      ),
    );
    expect(merged.errors).toBeUndefined();
    expect(merged.data?.node).toEqual({ name: "x", extra: "y" });
  });

  it("pushes streamed items onto the array at the pending path", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults(
        { data: { list: [0] }, pending: [{ id: "1", path: ["list"] }] },
        { incremental: [{ id: "1", items: [1, 2] }], hasNext: true },
        {
          incremental: [{ id: "1", items: [3] }],
          completed: [{ id: "1" }],
          hasNext: false,
        },
      ),
    );
    expect(merged.data?.list).toEqual([0, 1, 2, 3]);
  });

  it("collects errors from incremental entries and completed notices", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults(
        {
          data: { a: { keep: true }, b: null },
          pending: [
            { id: "0", path: ["a"], label: "fa" },
            { id: "1", path: ["b"], label: "fb" },
          ],
        },
        {
          incremental: [
            { id: "0", data: { added: 1 }, errors: [{ message: "partial" }] },
          ],
          completed: [{ id: "1", errors: [{ message: "fragment failed" }] }],
          hasNext: false,
        },
      ),
    );
    expect(merged.errors).toHaveLength(2);
    expect(merged.data?.a).toEqual({ keep: true, added: 1 });
  });

  it("carries initial errors through and ignores unknown / null-data entries", async () => {
    // data === null short-circuits the merge; an unknown id has no pending;
    // the `?? null`/`?? []` defaults fire because data/pending are absent.
    const merged = await mergeIncremental(
      craftIncrementalResults(
        { errors: [new GraphQLError("seed")] },
        { hasNext: true },
        {
          incremental: [{ id: "ghost", data: { ignored: true } }],
          hasNext: false,
        },
      ),
    );
    expect(merged.data).toBeNull();
    expect(merged.errors).toHaveLength(1);
  });

  it("registers a pending announced in a subsequent payload", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults(
        { data: { node: { name: "x" } } },
        // pending "0" is announced here, not in the initial result.
        {
          pending: [{ id: "0", path: ["node"], label: "late" }],
          incremental: [{ id: "0", data: { extra: "y" } }],
          completed: [{ id: "0" }],
          hasNext: false,
        },
      ),
    );
    expect(merged.data?.node).toEqual({ name: "x", extra: "y" });
  });

  it("tolerates a pending path that walks through a non-object and a non-array items target", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults(
        {
          // ["scalar","deeper"] walks into a string → defensive bail-out;
          // ["obj"] is an object, so items push finds a non-array container;
          // ["leaf"] resolves fully to null → the final-cursor guard bails.
          data: { scalar: "leaf", obj: { kind: "map" }, leaf: null },
          pending: [
            { id: "0", path: ["scalar", "deeper"] },
            { id: "1", path: ["obj"] },
            { id: "2", path: ["leaf"] },
          ],
        },
        {
          incremental: [
            { id: "0", data: { unreached: true } },
            { id: "1", items: [99] },
            { id: "2", data: { alsoUnreached: true } },
          ],
          completed: [{ id: "0" }, { id: "1" }, { id: "2" }],
          hasNext: false,
        },
      ),
    );
    expect(merged.errors).toBeUndefined();
    expect(merged.data?.scalar).toBe("leaf");
    expect(merged.data?.obj).toEqual({ kind: "map" });
    expect(merged.data?.leaf).toBeNull();
  });
});

describe("mergeIncremental (a stream that ends before its last payload)", () => {
  const CUT =
    "mergeIncremental: the stream of the incremental result ended before its last payload, the one with `hasNext: false`, so the result is not whole. A stream ends so when its execution was aborted, or when its `subsequentResults` was closed with `return()`. Execute the operation again; a caller that aborted on purpose tests `signal.aborted`.";
  /** One of two items arrived, and no payload says `hasNext: false`. */
  const craftCut = () =>
    craftIncrementalResults(
      { data: { items: [] }, pending: [{ id: "0", path: ["items"] }] },
      { incremental: [{ id: "0", items: ["a"] }], hasNext: true },
    );

  it("rejects with an error that says so, and answers no part", async () => {
    await expect(mergeIncremental(craftCut())).rejects.toThrow(new Error(CUT));
  });

  it("rejects so when the stream has no payload at all", async () => {
    await expect(
      mergeIncremental(craftIncrementalResults({ data: {}, hasNext: true })),
    ).rejects.toThrow(new Error(CUT));
  });

  it("rejects so when the stream was closed before it was read", async () => {
    const results = craftIncrementalResults(
      { data: {}, hasNext: true },
      { hasNext: false },
    );
    await results.subsequentResults.return();

    await expect(mergeIncremental(results)).rejects.toThrow(new Error(CUT));
  });

  it("does not take a payload without `hasNext` for the last", async () => {
    const decoded = JSON.parse(
      '{"incremental":[{"id":"0","items":["a"]}]}',
    ) as SubsequentIncrementalResult;

    await expect(
      mergeIncremental(
        craftIncrementalResults(
          { data: { items: [] }, pending: [{ id: "0", path: ["items"] }] },
          decoded,
        ),
      ),
    ).rejects.toThrow(new Error(CUT));
  });

  it("answers an initial result that says it is the last, with no later payload", async () => {
    const merged = await mergeIncremental(
      craftIncrementalResults({ data: { a: 1 }, hasNext: false }),
    );

    expect(merged).toEqual({ data: { a: 1 } });
  });
});

describe("extractStatic (build-time static extraction)", () => {
  it("runs nullary queries once and uri queries per entity", async () => {
    const { result, context } = await setup(MINIMAL_TTL);
    const results = await extractStatic({
      schema: result.schema,
      mapped: result.mapped,
      context,
      queries: [
        {
          name: "AllThings",
          text: `{ things(first: 10) { edges { node { name } } } }`,
        },
        {
          name: "ThingQuery",
          text: `query ThingQuery($uri: String!) { thing(uri: $uri) { name } }`,
          variables: { uri: "String!" },
        },
      ],
    });
    expect(results.get("AllThings")).toBeDefined();
    const perEntity = [...results.keys()].filter((k) =>
      k.startsWith("ThingQuery:"),
    );
    expect(perEntity).toEqual(["ThingQuery:http://example.org/widget"]);
    const widget = results.get("ThingQuery:http://example.org/widget");
    assertPresent(widget, "the ThingQuery result");
    assertData(widget);
    expect((widget.data.thing as { name: string }).name).toBe("Widget");
  });

  it("fails loudly on non-enumerable variables", async () => {
    const { result, context } = await setup(MINIMAL_TTL);
    await expect(
      extractStatic({
        schema: result.schema,
        mapped: result.mapped,
        context,
        queries: [
          {
            name: "Paginated",
            text: `query P($after: String) { things(after: $after) { edges { cursor } } }`,
            variables: { after: "String" },
          },
        ],
      }),
    ).rejects.toThrow(/non-enumerable/);
  });
});
