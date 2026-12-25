// =============================================================================
// What each deferred fragment gives Relay, through graphql's own incremental
// execution: one payload at the fragment's path, with every field the fragment
// asks for, in the order in which graphql finishes them. Relay reads a payload
// on its own, so a field that an earlier payload carried must be in it again.
// =============================================================================

import {
  buildSchema,
  type GraphQLSchema,
  legacyExecuteIncrementally,
  parse,
} from "graphql";
import { describe, expect, it } from "vitest";
import {
  adaptToRelayPayloads,
  type ExecuteLocalArgs,
  executeLocal,
  isIncrementalResults,
  mergeIncremental,
  type RelayLegacyPayload,
} from "../../lib/execution/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import { assertPresent } from "../index.js";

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

/** An error as a payload carries it, whatever its locations. */
const createFailure = (message: string, path: Array<string | number>) => ({
  message,
  path,
  locations: expect.any(Array),
});

interface Case {
  names: string;
  source: string;
  variableValues?: Record<string, unknown>;
  /** The payloads after the initial one; the last one is marked final. */
  later: RelayLegacyPayload[];
  /** A failure that empties more when the fields are not deferred. */
  mergesOtherwise?: boolean;
  /** The field that failed before and is not given again. */
  withholds?: string;
}

const CASES: Case[] = [
  {
    names: "a key that the query and the fragment both ask for",
    source: `
      { entry { __typename ... on Titled { __isTitled: __typename title } ...F @defer(label: "f") } }
      fragment F on Entry { ... on Titled { __isTitled: __typename } ... on Item { summary } }
    `,
    later: [
      {
        path: ["entry"],
        label: "f",
        data: {
          __typename: "Item",
          __isTitled: "Item",
          title: "title 1",
          summary: "summary 1",
        },
      },
    ],
  },
  {
    names: "a nested object that the query and the fragment share",
    source: `
      { item { tier { a } ...F @defer(label: "f") } }
      fragment F on Item { tier { a b } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { tier: { a: "a 1", b: "b 1" } },
      },
    ],
  },
  {
    names: "a list whose items the query and the fragment share",
    source: `
      { item { items { title } ...F @defer(label: "f") } }
      fragment F on Item { summary items { title summary tier { b } } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: {
          summary: "summary 1",
          items: [
            {
              title: "title 1.0",
              summary: "summary 1.0",
              tier: { b: "b 1.0" },
            },
            {
              title: "title 1.1",
              summary: "summary 1.1",
              tier: { b: "b 1.1" },
            },
          ],
        },
      },
    ],
  },
  {
    names: "a fragment on the root",
    source: `
      { item { title } ...F @defer(label: "f") }
      fragment F on Query { item { title summary } items(count: 1) { id } }
    `,
    later: [
      {
        path: [],
        label: "f",
        data: {
          item: { title: "title 1", summary: "summary 1" },
          items: [{ id: "0" }],
        },
      },
    ],
  },
  {
    names: "a deferred fragment inside another",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title summary ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary slow }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1", slow: "slow 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing but the deferred one inside it",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "two such fragments, one inside the other, on two objects",
    source: `
      { item { title tier { a } ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Middle @defer(label: "middle") }
      fragment Middle on Item { tier { a ...Inner @defer(label: "inner") } }
      fragment Inner on Tier { b }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "middle",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["item", "tier"],
        label: "inner",
        data: { a: "a 1", b: "b 1" },
      },
    ],
  },
  {
    names: "such a fragment around the items of a list, once",
    source: `
      { item { items { id } ...Outer @defer(label: "outer") } }
      fragment Outer on Item { items { id ...Inner @defer(label: "inner") } }
      fragment Inner on Item { title }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { items: [{ id: "1.0" }, { id: "1.1" }] },
      },
      {
        path: ["item", "items", 0],
        label: "inner",
        data: { id: "1.0", title: "title 1.0" },
      },
      {
        path: ["item", "items", 1],
        label: "inner",
        data: { id: "1.1", title: "title 1.1" },
      },
    ],
  },
  {
    names: "such a fragment on each item of a list",
    source: `
      { items(count: 2) { id ...Outer @defer(label: "outer") } }
      fragment Outer on Item { id ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary }
    `,
    later: [
      { path: ["items", 0], label: "outer", data: { id: "0" } },
      { path: ["items", 1], label: "outer", data: { id: "1" } },
      {
        path: ["items", 0],
        label: "inner",
        data: { id: "0", summary: "summary 0" },
      },
      {
        path: ["items", 1],
        label: "inner",
        data: { id: "1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing and holds no deferred one, at once",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { title }
      fragment G on Item { summary }
    `,
    later: [
      { path: ["item"], label: "f", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "such a fragment reached through two others, once",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") ...H @defer(label: "h") } }
      fragment F on Item { ...Shared }
      fragment G on Item { ...Shared }
      fragment Shared on Item { ... @defer(label: "inner") { title } }
      fragment H on Item { summary }
    `,
    later: [
      { path: ["item"], label: "f", data: { title: "title 1" } },
      { path: ["item"], label: "inner", data: { title: "title 1" } },
      { path: ["item"], label: "g", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "h",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "such a fragment without a label",
    source: `
      { item { title ... @defer { title } ...G @defer(label: "g") } }
      fragment G on Item { summary }
    `,
    later: [
      { path: ["item"], data: { title: "title 1" } },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing to the deferred one around it",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { summary ...Inner @defer(label: "inner") }
      fragment Inner on Item { title summary }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    // graphql announces C only when B is delivered. That the deferred fragment
    // inside Shared is delivered before says nothing of C.
    names: "a fragment around one that was delivered before, once and whole",
    source: `
      { item { title ...Shared ...B @defer(label: "b") } }
      fragment Shared on Item { id ...Inner @defer(label: "inner") }
      fragment Inner on Item { tier { a } }
      fragment B on Item { summary ...C @defer(label: "c") }
      fragment C on Item { ... on Titled { __isTitled: __typename } slow ...Shared }
    `,
    later: [
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", id: "1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "b",
        data: {
          title: "title 1",
          id: "1",
          tier: { a: "a 1" },
          summary: "summary 1",
        },
      },
      {
        path: ["item"],
        label: "c",
        data: {
          title: "title 1",
          id: "1",
          tier: { a: "a 1" },
          summary: "summary 1",
          __isTitled: "Item",
          slow: "slow 1",
        },
      },
    ],
  },
  {
    names: "three fragments, each inside the one before",
    source: `
      { item { id ...A @defer(label: "a") } }
      fragment A on Item { title ...B @defer(label: "b") }
      fragment B on Item { summary ...C @defer(label: "c") }
      fragment C on Item { slow }
    `,
    later: [
      { path: ["item"], label: "a", data: { id: "1", title: "title 1" } },
      {
        path: ["item"],
        label: "b",
        data: { id: "1", title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "c",
        data: {
          id: "1",
          title: "title 1",
          summary: "summary 1",
          slow: "slow 1",
        },
      },
    ],
  },
  {
    names: "a fragment on a field that the query asks for twice",
    source: `
      { item { ...A @defer(label: "a") } item { title } }
      fragment A on Item { title ...B @defer(label: "b") }
      fragment B on Item { summary }
    `,
    later: [
      { path: ["item"], label: "a", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "b",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing to a streamed item",
    source: `
      { items(count: 2) @stream(initialCount: 1, label: "s") { id ...F @defer(label: "f") } }
      fragment F on Item { id }
    `,
    later: [
      { path: ["items", 0], label: "f", data: { id: "0" } },
      { path: ["items", 1], label: "s", data: { id: "1" } },
      { path: ["items", 1], label: "f", data: { id: "1" } },
    ],
  },
  {
    names: "such a fragment on the items of a stream inside another",
    source: `
      { item { id ...F @defer(label: "f") } }
      fragment F on Item { items @stream(initialCount: 1, label: "s") { id ...G @defer(label: "g") } }
      fragment G on Item { id }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { id: "1", items: [{ id: "1.0" }] },
      },
      { path: ["item", "items", 0], label: "g", data: { id: "1.0" } },
      { path: ["item", "items", 1], label: "s", data: { id: "1.1" } },
      { path: ["item", "items", 1], label: "g", data: { id: "1.1" } },
    ],
  },
  {
    names: "such a fragment around one that fails",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Inner @defer(label: "inner") }
      fragment Inner on Item { strict }
    `,
    later: [
      { path: ["item"], label: "outer", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "inner",
        data: null,
        errors: [createFailure("no strict", ["item", "strict"])],
      },
    ],
    mergesOtherwise: true,
  },
  {
    names: "a fragment on a streamed item, with a nested object",
    source: `
      { items(count: 2) @stream(initialCount: 1, label: "s") { title tier { a } ...F @defer(label: "f") } }
      fragment F on Item { title tier { a b } }
    `,
    later: [
      {
        path: ["items", 1],
        label: "s",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["items", 0],
        label: "f",
        data: { title: "title 0", tier: { a: "a 0", b: "b 0" } },
      },
      {
        path: ["items", 1],
        label: "f",
        data: { title: "title 1", tier: { a: "a 1", b: "b 1" } },
      },
    ],
  },
  {
    names: "a stream inside a deferred fragment, counted from its own items",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { items @stream(initialCount: 1, label: "s") { title } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", items: [{ title: "title 1.0" }] },
      },
      { path: ["item", "items", 1], label: "s", data: { title: "title 1.1" } },
    ],
  },
  {
    names: "two fragments that share a field, each with its own label",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { summary }
      fragment G on Item { summary tier { a } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1", tier: { a: "a 1" } },
      },
    ],
  },
  {
    names: "two fragments that ask for the same fields",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { summary }
      fragment G on Item { summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a field asked for under several aliases",
    source: `
      { item { one: title nest: tier { a } ...F @defer(label: "f") } }
      fragment F on Item { one: title two: title nest: tier { a z: b } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: {
          one: "title 1",
          two: "title 1",
          nest: { a: "a 1", z: "b 1" },
        },
      },
    ],
  },
  {
    names: "a field asked for under the alias __proto__",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { __proto__: summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: JSON.parse(`{ "title": "title 1", "__proto__": "summary 1" }`),
      },
    ],
  },
  {
    names: "a fragment that fails",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { summary strict }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: null,
        errors: [createFailure("no strict", ["item", "strict"])],
      },
    ],
    mergesOtherwise: true,
  },
  {
    names: "a fragment with a field that fails and can be null",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", bad: null, summary: "summary 1" },
        errors: [createFailure("no bad", ["item", "bad"])],
      },
    ],
  },
  {
    names: "every error of a fragment that graphql gives in several entries",
    source: `
      { item { title tier { a } ...F @defer(label: "f") } }
      fragment F on Item { bad tier { broken } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", tier: { a: "a 1", broken: null }, bad: null },
        errors: [
          createFailure("no broken", ["item", "tier", "broken"]),
          createFailure("no bad", ["item", "bad"]),
        ],
      },
    ],
  },
  {
    names: "a field that failed in one fragment, which the next leaves out",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { bad ...G @defer(label: "g") }
      fragment G on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", bad: null },
        errors: [createFailure("no bad", ["item", "bad"])],
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a field that failed in the query, which the fragment leaves out",
    source: `
      { item { title bad ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "an object that a failure inside it emptied, left out as well",
    source: `
      { item { title tier { a strict } ...F @defer(label: "f") } }
      fragment F on Item { tier { a } summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "tier",
  },
  {
    names: "a field that failed in the items of a list",
    source: `
      { items(count: 2) { title bad } ...F @defer(label: "f") }
      fragment F on Query { items(count: 2) { bad summary } }
    `,
    later: [
      {
        path: [],
        label: "f",
        data: {
          items: [
            { title: "title 0", summary: "summary 0" },
            { title: "title 1", summary: "summary 1" },
          ],
        },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a field that failed in a streamed item",
    source: `
      { items(count: 1) @stream(label: "s") { title bad ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["items", 0],
        label: "s",
        data: { title: "title 0", bad: null },
        errors: [createFailure("no bad", ["items", 0, "bad"])],
      },
      {
        path: ["items", 0],
        label: "f",
        data: { title: "title 0", summary: "summary 0" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a fragment whose condition holds",
    source: `
      query ($on: Boolean!) { item { title ...F @defer(if: $on, label: "f") } }
      fragment F on Item { summary }
    `,
    variableValues: { on: true },
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
];

describe("the payloads for Relay after the initial one", () => {
  it.each(CASES)("hold $names", async ({ source, variableValues, later }) => {
    const payloads = await collectPayloads({ source, variableValues });

    const expected = later.map((payload, index) =>
      index === later.length - 1
        ? { ...payload, extensions: { is_final: true } }
        : payload,
    );
    expect(payloads.slice(1)).toEqual(expected);
  });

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
    );
    await payloads.next();
    controller.abort(new Error("gone"));

    await expect(payloads.next()).rejects.toThrow("gone");
  });

  it("leave out a fragment that graphql does not announce when the result is a copy", async () => {
    const result = await execute({
      source: `
        { item { title ...Outer @defer(label: "outer") } }
        fragment Outer on Item { title ...Inner @defer(label: "inner") }
        fragment Inner on Item { summary }
      `,
    });

    const labels: unknown[] = [];
    for await (const { label } of adaptToRelayPayloads({ ...result })) {
      labels.push(label);
    }

    expect(labels).toEqual([undefined, "inner"]);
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
  it.each(CASES.filter(({ mergesOtherwise }) => !mergesOtherwise))(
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

  it.each(CASES)(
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
