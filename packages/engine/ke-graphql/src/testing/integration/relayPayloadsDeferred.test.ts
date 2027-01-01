// =============================================================================
// What each deferred fragment gives Relay, through graphql's own incremental
// execution: one payload at the fragment's path, with every field the fragment
// asks for, in the order in which graphql finishes them. Relay reads a payload
// on its own, so a field that an earlier payload carried must be in it again.
// =============================================================================

import {
  buildSchema,
  experimentalExecuteIncrementally,
  type GraphQLSchema,
  legacyExecuteIncrementally,
  parse,
} from "graphql";
import { describe, expect, it } from "vitest";
import {
  adaptToRelayPayloads,
  type ExecuteLocalArgs,
  executeLocal,
  type IncrementalResults,
  isIncrementalResults,
  mergeIncremental,
  type RelayLegacyPayload,
} from "../../lib/execution/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import { assertPresent, catchRejection, DEFERRED_CASES } from "../index.js";

const SDL = `
  directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT
  directive @stream(if: Boolean! = true, label: String, initialCount: Int! = 0) on FIELD
  interface Titled { title: String }
  type Tier { a: String b: String broken: String strict: String! }
  type Item implements Titled {
    id: ID
    title: String
    summary: String
    slow: String
    tier: Tier
    items: [Item]
    bad: String
    strict: String!
  }
  type Other { id: ID }
  union Entry = Item | Other
  type Query { item: Item entry: Entry items(count: Int = 3): [Item] }
`;

const fail = (message: string) => () => {
  throw new Error(message);
};

/** An item: its summary and its tier's `b` settle later than the rest. */
const createItem = (
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  __typename: "Item",
  id,
  title: `title ${id}`,
  summary: async () => `summary ${id}`,
  slow: async () => `slow ${id}`,
  tier: {
    a: `a ${id}`,
    b: async () => `b ${id}`,
    broken: fail("no broken"),
    strict: fail("no tier"),
  },
  items: () => [createItem(`${id}.0`), createItem(`${id}.1`)],
  bad: fail("no bad"),
  strict: fail("no strict"),
  ...overrides,
});

const createSchema = (
  overrides: Record<string, unknown> = {},
): GraphQLSchema => {
  const schema = buildSchema(SDL);
  const fields = schema.getQueryType()?.getFields();
  assertPresent(fields, "the fields of Query");
  assertPresent(fields.item, "Query.item");
  assertPresent(fields.entry, "Query.entry");
  assertPresent(fields.items, "Query.items");
  fields.item.resolve = () => createItem("1", overrides);
  fields.entry.resolve = () => createItem("1", overrides);
  fields.items.resolve = (_source, { count }) =>
    Array.from({ length: count }, (_, index) =>
      createItem(String(index), overrides),
    );
  return schema;
};

const execute = (args: Partial<ExecuteLocalArgs> & { source: string }) =>
  executeLocal({
    schema: createSchema(),
    contextValue: {} as CompilerContext,
    ...args,
  });

const freezeDeep = (value: unknown): void => {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freezeDeep);
  }
};

/**
 * Every payload the operation yields. Each is frozen as it arrives, and
 * compared at the end with a clone made then: a payload that is changed once
 * it was handed out fails the test that reads it.
 */
const collectPayloads = async (
  args: Partial<ExecuteLocalArgs> & { source: string },
): Promise<RelayLegacyPayload[]> => {
  const payloads: RelayLegacyPayload[] = [];
  const clones: RelayLegacyPayload[] = [];
  for await (const payload of adaptToRelayPayloads(await execute(args))) {
    freezeDeep(payload);
    payloads.push(payload);
    clones.push(structuredClone(payload));
  }
  expect(payloads).toEqual(clones);
  return payloads;
};

/** The errors as a payload carries them, whatever their locations. */
const expectErrors = (errors: ReadonlyArray<object>) =>
  errors.map((error) => ({ ...error, locations: expect.any(Array) }));

describe("the payloads for Relay after the initial one", () => {
  it.each(DEFERRED_CASES)(
    "hold $names",
    async ({ source, variableValues, later }) => {
      const payloads = await collectPayloads({ source, variableValues });

      const expected = later.map(({ errors, ...payload }, index) => ({
        ...payload,
        ...(errors ? { errors: expectErrors(errors) } : {}),
        ...(index === later.length - 1
          ? { extensions: { is_final: true } }
          : {}),
      }));
      expect(payloads.slice(1)).toEqual(expected);
    },
  );

  it("are none for a fragment whose condition does not hold", async () => {
    const payloads = await collectPayloads({
      source: `
        query ($on: Boolean!) { item { title ...F @defer(if: $on, label: "f") } }
        fragment F on Item { summary }
      `,
      variableValues: { on: false },
    });

    expect(payloads).toEqual([
      {
        data: { item: { title: "title 1", summary: "summary 1" } },
        extensions: { is_final: true },
      },
    ]);
  });

  it("are one for each of 100 deferred items, which holds that item alone", async () => {
    const payloads = await collectPayloads({
      source: `
        { items(count: 100) { id tier { a } ...F @defer(label: "f") } }
        fragment F on Item { summary tier { b } }
      `,
    });

    expect(payloads).toHaveLength(101);
    for (const [index, payload] of payloads.slice(1).entries()) {
      expect(payload.path).toEqual(["items", index]);
      expect(payload.data).toEqual({
        id: `${index}`,
        summary: `summary ${index}`,
        tier: { a: `a ${index}`, b: `b ${index}` },
      });
    }
  });

  it.each([
    {
      names: "the operation has a variable",
      source: `
        query X($on: Boolean!) { item { title ...Outer @defer(label: "outer", if: $on) } }
      `,
      args: { variableValues: { on: true } },
    },
    {
      names: "the document has several operations",
      source: `
        query X { item { title ...Outer @defer(label: "outer") } }
        query Y { item { id } }
      `,
      args: { operationName: "X" },
    },
  ])(
    "have the fragment that graphql does not announce when $names",
    async ({ source, args }) => {
      const payloads = await collectPayloads({
        source: `
          ${source}
          fragment Outer on Item { title ...Inner @defer(label: "inner") }
          fragment Inner on Item { summary }
        `,
        ...args,
      });

      expect(payloads.map(({ label }) => label)).toEqual([
        undefined,
        "outer",
        "inner",
      ]);
    },
  );

  it("are none for a fragment on a type the object does not have", async () => {
    const payloads = await collectPayloads({
      source: `
        { entry { __typename ... on Item { title } ...F @defer(label: "f") ...G @defer(label: "g") } }
        fragment F on Entry { ... on Item { summary } }
        fragment G on Other { id }
      `,
    });

    expect(payloads.map(({ label }) => label)).toEqual([undefined, "f"]);
  });

  it("stop at an abort between the initial one and a fragment that adds nothing", async () => {
    const controller = new AbortController();
    const payloads = adaptToRelayPayloads(
      await execute({
        source: `
          { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
          fragment F on Item { title }
          fragment G on Item { summary }
        `,
        abortSignal: controller.signal,
      }),
      { signal: controller.signal },
    );
    await payloads.next();
    controller.abort(new Error("gone"));

    await expect(payloads.next()).rejects.toThrow("gone");
  });

  const UNANNOUNCED = `
    { item { title ...Outer @defer(label: "outer") } }
    fragment Outer on Item { title ...Inner @defer(label: "inner") }
    fragment Inner on Item { summary }
  `;

  it("include a fragment that graphql does not announce when the result is a copy", async () => {
    const result = await execute({ source: UNANNOUNCED });

    const labels: unknown[] = [];
    for await (const { label } of adaptToRelayPayloads({ ...result })) {
      labels.push(label);
    }

    expect(labels).toEqual([undefined, "outer", "inner"]);
  });

  it("include it for a result of graphql's own executor that was given its operation", async () => {
    const operation = { schema: createSchema(), document: parse(UNANNOUNCED) };
    const result = await experimentalExecuteIncrementally(operation);
    if (!("initialResult" in result)) {
      throw new Error("the operation did not defer");
    }

    const labels: unknown[] = [];
    for await (const { label } of adaptToRelayPayloads({
      ...result,
      operation,
    })) {
      labels.push(label);
    }

    expect(labels).toEqual([undefined, "outer", "inner"]);
  });

  describe("for a result whose operation member is not what was executed", () => {
    const TWO_OPERATIONS = `
      query Q($count: Int!) { items(count: $count) { title ...F @defer(label: "f") } }
      query Other { item { id } }
      fragment F on Item { summary }
    `;
    const executed = {
      schema: createSchema(),
      document: parse(TWO_OPERATIONS),
      variableValues: { count: 1 },
      operationName: "Q",
    };

    /** What the first read rejects with, for the result with `operation`. */
    const readWith = async (operation: unknown): Promise<unknown> => {
      const result = await experimentalExecuteIncrementally(executed);
      if (!("initialResult" in result)) {
        throw new Error("the operation did not defer");
      }
      const copy = { ...result, operation } as IncrementalResults;
      return catchRejection(adaptToRelayPayloads(copy).next());
    };

    it("yield the payloads when the member is the arguments that were executed", async () => {
      const result = await experimentalExecuteIncrementally(executed);
      if (!("initialResult" in result)) {
        throw new Error("the operation did not defer");
      }

      const labels: unknown[] = [];
      for await (const { label } of adaptToRelayPayloads({
        ...result,
        operation: executed,
      })) {
        labels.push(label);
      }

      expect(labels).toEqual([undefined, "f"]);
    });

    it.each([
      {
        mismatch: "lacks the value of a required variable",
        operation: { ...executed, variableValues: undefined },
        reason:
          'Variable "$count" has invalid value: Expected a value of non-null type "Int!" to be provided.',
      },
      {
        mismatch: "names no operation of a document that holds two",
        operation: { ...executed, operationName: undefined },
        reason:
          "Must provide operation name if query contains multiple operations.",
      },
      {
        mismatch: "names an operation the document does not hold",
        operation: { ...executed, operationName: "Absent" },
        reason: 'Unknown operation named "Absent".',
      },
      {
        mismatch: "has a schema that is none",
        operation: { ...executed, schema: {} },
        reason: "Expected {} to be a GraphQL schema.",
      },
    ])(
      "throw on the first read when it $mismatch",
      async ({ operation, reason }) => {
        const error = await readWith(operation);

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe(
          `adaptToRelayPayloads: the \`operation\` member of the incremental result is not the operation that was executed: ${reason} Give it the arguments the executor was given: schema, document, variableValues and operationName.`,
        );
        expect((error as Error).cause).toBeDefined();
      },
    );

    it.each([
      {
        lack: "the result has no operation member",
        operation: undefined,
        missing: "the incremental result has no `operation` member",
      },
      {
        lack: "the member has no schema",
        operation: { ...executed, schema: undefined },
        missing:
          "the `operation` member of the incremental result has no `schema`",
      },
      {
        lack: "the member has no document",
        operation: { ...executed, document: undefined },
        missing:
          "the `operation` member of the incremental result has no parsed `document`, as graphql's `parse` returns it",
      },
      {
        lack: "the member has the source text for its document",
        operation: { ...executed, document: TWO_OPERATIONS },
        missing:
          "the `operation` member of the incremental result has no parsed `document`, as graphql's `parse` returns it",
      },
    ])("throw on the first read when $lack", async ({ operation, missing }) => {
      const error = await readWith(operation);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        `adaptToRelayPayloads: ${missing}. Add the arguments the executor was given: { ...results, operation: { schema, document, variableValues, operationName } }.`,
      );
    });
  });

  it("close graphql's stream when the first read throws", async () => {
    const operation = { schema: createSchema(), document: parse(UNANNOUNCED) };
    const result = await experimentalExecuteIncrementally(operation);
    if (!("initialResult" in result)) {
      throw new Error("the operation did not defer");
    }

    await catchRejection(
      adaptToRelayPayloads({
        ...result,
        operation: { ...operation, operationName: "Absent" },
      }).next(),
    );

    expect(await result.subsequentResults.next()).toEqual({
      done: true,
      value: undefined,
    });
  });

  it("hold objects without a prototype in their data, which a clone gives one", async () => {
    const payloads = await collectPayloads({
      source: `
        { item { title tier { a } ...F @defer(label: "f") } }
        fragment F on Item { summary tier { b } }
      `,
    });
    const readPrototypes = ({ data }: RelayLegacyPayload) => {
      const item = data?.item ?? data;
      const { tier } = item as { tier: object };
      return [data, item, tier].map(Object.getPrototypeOf);
    };

    expect(payloads.map(({ label }) => label)).toEqual([undefined, "f"]);
    for (const payload of payloads) {
      expect(readPrototypes(payload)).toEqual([null, null, null]);
      expect(readPrototypes(structuredClone(payload))).toEqual([
        Object.prototype,
        Object.prototype,
        Object.prototype,
      ]);
    }
  });

  it("leave graphql's initial result as it was", async () => {
    const result = await execute({
      source: `
        { item { title tier { a } ...F @defer(label: "f") } }
        fragment F on Item { summary tier { b } }
      `,
    });
    if (!isIncrementalResults(result)) {
      throw new Error("the operation did not defer");
    }
    const before = structuredClone(result.initialResult);

    for await (const _payload of adaptToRelayPayloads(result)) {
      // Read to the end.
    }

    expect(result.initialResult).toEqual(before);
  });
});

describe("the order of the payloads for Relay", () => {
  it("does not hold a fragment that adds nothing for one that is still to come", async () => {
    const payloads = adaptToRelayPayloads(
      await execute({
        source: `
          { item { title ...Slow @defer(label: "slow") ...Given @defer(label: "given") } }
          fragment Slow on Item { slow }
          fragment Given on Item { title }
        `,
        schema: createSchema({ slow: () => new Promise(() => {}) }),
      }),
    );

    await payloads.next();

    expect((await payloads.next()).value).toEqual({
      path: ["item"],
      label: "given",
      data: { title: "title 1" },
    });
  });

  const source = `
    { item { title ...Slow @defer(label: "slow") ...Fast @defer(label: "fast") } }
    fragment Slow on Item { slow }
    fragment Fast on Item { summary }
  `;

  it("does not hold the initial payload, nor a finished fragment, for one that is still to come", async () => {
    const slow = Promise.withResolvers<string>();
    const payloads = adaptToRelayPayloads(
      await execute({
        source,
        schema: createSchema({ slow: () => slow.promise }),
      }),
    );

    const initial = await payloads.next();
    const fast = await payloads.next();
    slow.resolve("at last");
    const last = await payloads.next();

    expect(initial.value).toEqual({ data: { item: { title: "title 1" } } });
    expect(fast.value).toEqual({
      path: ["item"],
      label: "fast",
      data: { title: "title 1", summary: "summary 1" },
    });
    expect(last.value).toEqual({
      path: ["item"],
      label: "slow",
      data: { title: "title 1", summary: "summary 1", slow: "at last" },
      extensions: { is_final: true },
    });
    expect((await payloads.next()).done).toBe(true);
  });
});

describe("mergeIncremental, for the operations above", () => {
  it.each(DEFERRED_CASES.filter(({ mergesOtherwise }) => !mergesOtherwise))(
    "answers what the operation answers without the directives: $names",
    async ({ source, variableValues }) => {
      const deferred = await execute({ source, variableValues });
      const whole = source.replaceAll(/@(defer|stream)\([^)]*\)/g, "");
      // Given parsed, so that a variable only a directive used is not refused.
      const plain = await execute({
        source: whole,
        document: parse(whole),
        variableValues,
      });
      if (!isIncrementalResults(deferred) || isIncrementalResults(plain)) {
        throw new Error("the directives did not select the execution");
      }

      expect((await mergeIncremental(deferred)).data).toEqual(plain.data);
    },
  );
});

// graphql's older executor answers one payload for each deferred fragment with
// all the fields of that fragment, resolved again. It is what Relay's format
// was made for, so it says which payloads and which fields must be there.
describe("the payloads for Relay beside those of graphql's legacy executor", () => {
  interface LegacyPayload {
    label: string | undefined;
    path: ReadonlyArray<string | number>;
    data: unknown;
  }

  const collectLegacy = async (
    source: string,
    variableValues?: Record<string, unknown>,
  ): Promise<LegacyPayload[]> => {
    const result = await legacyExecuteIncrementally({
      schema: createSchema(),
      document: parse(source),
      variableValues,
    });
    if (!("initialResult" in result)) {
      throw new Error("the operation did not defer");
    }
    const payloads: LegacyPayload[] = [];
    for await (const { incremental } of result.subsequentResults) {
      for (const entry of incremental ?? []) {
        const { label, path } = entry;
        assertPresent(path, "the path of a legacy payload");
        if ("items" in entry) {
          const [item] = entry.items ?? [];
          payloads.push({ label, path, data: item });
        } else {
          payloads.push({ label, path, data: entry.data });
        }
      }
    }
    return payloads;
  };

  const omitField = (value: unknown, field: string | undefined): unknown =>
    JSON.parse(
      JSON.stringify(value, (key, member) =>
        key === field ? undefined : member,
      ),
    );

  it.each(DEFERRED_CASES)(
    "hold the same fields and more: $names",
    async ({ source, variableValues, withholds }) => {
      const legacy = await collectLegacy(source, variableValues);
      const payloads = await collectPayloads({ source, variableValues });

      expect(legacy.length).toBeGreaterThan(0);
      for (const { label, path, data } of legacy) {
        const payload = payloads.find(
          (candidate) =>
            candidate.label === label &&
            JSON.stringify(candidate.path) === JSON.stringify(path),
        );
        assertPresent(payload, `the payload of ${label} at ${path.join(".")}`);
        // The one difference: a field whose error was already yielded, or an
        // object that the error emptied. The legacy executor resolves it again
        // for the fragment alone, where graphql answers it once for both.
        const expected = label === "s" ? data : omitField(data, withholds);
        if (expected === null) {
          expect(payload.data).toBeNull();
        } else {
          expect(payload.data).toMatchObject(expected as object);
        }
      }
    },
  );
});
