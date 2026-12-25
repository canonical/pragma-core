// =============================================================================
// Which deferred fragments an operation has in the data of its result, each
// under the one it is directly inside: through fields, aliases, lists, streams,
// named and inline fragments, type conditions, and the conditions of variables.
// =============================================================================

import { buildSchema, parse, validateExecutionArgs } from "graphql";
import { describe, expect, it } from "vitest";
import findDeferredFragments from "./findDeferredFragments.js";
import type { DeferredFragment } from "./types.js";

const schema = buildSchema(`
  directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT
  directive @stream(if: Boolean! = true, label: String, initialCount: Int! = 0) on FIELD
  interface Titled { title: String }
  type Node implements Titled { title: String child: Node children: [Node] any: Any anys: [Any] titled: Titled }
  type Other { title: String }
  union Any = Node | Other
  type Query { node: Node }
`);

const readOperation = (
  source: string,
  variableValues: Record<string, unknown> = {},
  options: Parameters<typeof parse>[1] = {},
) =>
  findDeferredFragments(
    validateExecutionArgs({
      schema,
      document: parse(source, options),
      variableValues,
    }),
  );

/** A fragment as `label at path`, with those inside it under it. */
interface Outline {
  [labelAndPath: string]: Outline;
}

const outline = (fragments: DeferredFragment[], data: unknown): Outline =>
  Object.fromEntries(
    fragments.map((fragment) => {
      const object = fragment.path.reduce<unknown>(
        (value, key) => (value as Record<string | number, unknown>)[key],
        data,
      );
      return [
        `${fragment.label} at ${fragment.path.join(".")}`,
        outline(fragment.findInner(object), data),
      ];
    }),
  );

const outlineResult = (
  source: string,
  data: unknown,
  variableValues?: Record<string, unknown>,
): Outline =>
  outline(readOperation(source, variableValues).findInResult(data), data);

const NODE = { node: { title: "T" } };

describe("findDeferredFragments", () => {
  it.each([
    {
      names: "none in a query without one",
      source: `{ node { ... { title } } }`,
      data: NODE,
      found: {},
    },
    {
      names: "each under the one it is directly inside",
      source: `
        { node { ...A @defer(label: "a") ... @defer(label: "d") { title } } }
        fragment A on Node { ...B @defer(label: "b") }
        fragment B on Node { ... { ...C @defer(label: "c") } }
        fragment C on Node { title }
      `,
      data: NODE,
      found: {
        "a at node": { "b at node": { "c at node": {} } },
        "d at node": {},
      },
    },
    {
      names: "one on each object of a list, under the key of its alias",
      source: `
        { node { ... @defer(label: "a") { kids: children { child {
          ... @defer(label: "b") { title }
        } } } } }
      `,
      data: {
        node: { kids: [{ child: {} }, null, { child: null }, { child: {} }] },
      },
      found: {
        "a at node": {
          "b at node.kids.0.child": {},
          "b at node.kids.3.child": {},
        },
      },
    },
    {
      names: "one on the root",
      source: `{ ... @defer(label: "a") { node { ... @defer(label: "b") { title } } } }`,
      data: NODE,
      found: { "a at ": { "b at node": {} } },
    },
    {
      names: "none on an object that is null or was not delivered",
      source: `
        { node { child { ... @defer(label: "a") { title } } other: child { ... @defer(label: "b") { title } } } }
      `,
      data: { node: { child: null } },
      found: {},
    },
    {
      names: "one reached in two ways under the first, as graphql does",
      source: `
        { node { ...A @defer(label: "a") ...B @defer(label: "b") } }
        fragment A on Node { ...C }
        fragment B on Node { ...C }
        fragment C on Node { ...D @defer(label: "d") }
        fragment D on Node { title }
      `,
      data: NODE,
      found: { "a at node": { "d at node": {} }, "b at node": {} },
    },
    {
      names: "one reached outside any other under none",
      source: `
        { node { ...C ...B @defer(label: "b") } }
        fragment B on Node { ...C }
        fragment C on Node { ...D @defer(label: "d") }
        fragment D on Node { title }
      `,
      data: NODE,
      found: { "d at node": {}, "b at node": {} },
    },
    {
      names: "an inline one in a fragment reached in two ways, under both",
      source: `
        { node { ...A @defer(label: "a") ...B @defer(label: "b") } }
        fragment A on Node { ...C }
        fragment B on Node { ...C }
        fragment C on Node { ... @defer(label: "d") { title } }
      `,
      data: NODE,
      found: {
        "a at node": { "d at node": {} },
        "b at node": { "d at node": {} },
      },
    },
    {
      names:
        "an inline one in a fragment reached outside any other, under none",
      source: `
        { node { ...C ...B @defer(label: "b") } }
        fragment B on Node { ...C }
        fragment C on Node { ... @defer(label: "d") { title } }
      `,
      data: NODE,
      found: { "d at node": {}, "b at node": {} },
    },
    {
      names: "one in each selection of the same field",
      source: `
        { node { ... @defer(label: "a") { title } } node { ... @defer(label: "b") { title } } }
      `,
      data: NODE,
      found: { "a at node": {}, "b at node": {} },
    },
    {
      names: "one without a label",
      source: `{ node { ... @defer { ... @defer(label: "b") { title } } } }`,
      data: NODE,
      found: { "undefined at node": { "b at node": {} } },
    },
    {
      names: "one whose type condition holds, on an object",
      source: `
        { node {
          ... on Titled @defer(label: "a") { title }
          ... on Node @defer(label: "b") { title }
          ... on Any @defer(label: "c") { ... on Other { title } ... on Other @defer(label: "d") { title } }
        } }
      `,
      data: NODE,
      found: { "a at node": {}, "b at node": {}, "c at node": {} },
    },
    {
      names: "one whose type condition holds, by the name of the type",
      source: `
        { node { any { ...Name ...Name
          ... on Node @defer(label: "a") { title }
          ... on Other @defer(label: "b") { title }
          ... on Titled @defer(label: "c") { title }
        } } }
        fragment Name on Any { kind: __typename }
      `,
      data: { node: { any: { kind: "Other" } } },
      found: { "b at node.any": {} },
    },
    {
      names: "those of its own type on each item of a list that mixes types",
      source: `
        { node { anys { __typename
          ... on Node @defer(label: "a") { child { ... @defer(label: "b") { title } } }
          ... on Other @defer(label: "c") { title }
        } } }
      `,
      data: {
        node: {
          anys: [
            { __typename: "Node", child: {} },
            { __typename: "Other" },
            { __typename: "Node", child: null },
          ],
        },
      },
      found: {
        "a at node.anys.0": { "b at node.anys.0.child": {} },
        "c at node.anys.1": {},
        "a at node.anys.2": {},
      },
    },
    {
      names:
        "only one on the whole type when the name of the type was not delivered",
      source: `
        { node { titled { title
          ... on Titled @defer(label: "a") { title }
          ... on Node @defer(label: "b") { __typename title }
        } } }
      `,
      data: { node: { titled: { title: "T" } } },
      found: { "a at node.titled": {} },
    },
    {
      names:
        "one by the name of the type, not by a field that has the same key on another type",
      source: `
        { node { any {
          ... on Node { kind: __typename }
          ... on Other { kind: title }
          __typename
          ... on Node @defer(label: "a") { title }
          ... on Other @defer(label: "b") { title }
        } } }
      `,
      data: { node: { any: { kind: "Node", __typename: "Other" } } },
      found: { "b at node.any": {} },
    },
    {
      names:
        "none on a narrower type when the only key for its name is another field elsewhere",
      source: `
        { node { any {
          ... on Node { kind: __typename }
          ... on Other { kind: title }
          ... on Node @defer(label: "a") { title }
        } } }
      `,
      data: { node: { any: { kind: "Node" } } },
      found: {},
    },
    {
      names: "none in a fragment the document does not define",
      source: `
        { node { any { __typename ...Absent @defer(label: "a") } } }
      `,
      data: { node: { any: { __typename: "Node" } } },
      found: {},
    },
  ])("finds $names", ({ source, data, found }) => {
    expect(outlineResult(source, data)).toEqual(found);
  });

  it.each([
    { on: {}, found: { "a at node": { "b at node": {} } } },
    { on: { deferred: false }, found: { "b at node": {} } },
    { on: { skipped: true }, found: { "a at node": {} } },
    { on: { included: false }, found: { "a at node": {} } },
  ])("follows the conditions when the variables are $on", ({ on, found }) => {
    const source = `
      query ($deferred: Boolean! = true, $skipped: Boolean! = false, $included: Boolean! = true) {
        node { ... @defer(label: "a", if: $deferred) {
          ... @skip(if: $skipped) { ... @include(if: $included) {
            ... @defer(label: "b") { title }
          } }
        } }
      }
    `;

    expect(outlineResult(source, NODE, on)).toEqual(found);
  });

  describe("in a list with @stream", () => {
    const readStreamed = (on: boolean) => {
      const operation = readOperation(
        `
          query ($on: Boolean!) { node { ... @defer(label: "a") {
            children @stream(if: $on, initialCount: 1) { ... @defer(label: "b") { title } }
          } } }
        `,
        { on },
      );
      const node = { children: [{ title: "0" }, { title: "1" }] };
      const [outer] = operation.findInResult({ node });
      const inner = outer?.findInner(node) ?? [];
      return { operation, inner };
    };

    it("finds those of the items that come with the list, then those of each later one", () => {
      const { operation, inner } = readStreamed(true);

      expect(inner).toEqual([
        {
          label: "b",
          path: ["node", "children", 0],
          findInner: expect.any(Function),
        },
      ]);
      expect(
        operation.findInItem(["node", "children"], 1, { title: "1" }),
      ).toEqual([
        {
          label: "b",
          path: ["node", "children", 1],
          findInner: expect.any(Function),
        },
      ]);
    });

    it("finds those of every item when its condition does not hold", () => {
      expect(readStreamed(false).inner).toHaveLength(2);
    });

    it("finds none for a list that was not delivered", () => {
      const operation = readOperation(`{ node { title } }`);

      expect(operation.findInItem(["absent"], 0, {})).toEqual([]);
    });
  });

  it.each([
    {
      names: "the arguments are not valid",
      operation: readOperation("{ node { title } } { node { title } }"),
    },
    {
      names: "a fragment declares variables",
      operation: readOperation(
        `
          { node { ...A(off: false) @defer(label: "a") } }
          fragment A($off: Boolean!) on Node { title @skip(if: $off) }
        `,
        {},
        { experimentalFragmentArguments: true },
      ),
    },
  ])("finds none when $names", ({ operation }) => {
    expect(operation.findInResult(NODE)).toEqual([]);
    expect(operation.findInItem(["node"], 0, {})).toEqual([]);
  });

  it.each([
    {
      on: "an object type",
      select: (inner: string) => `node ${inner}`,
      data: NODE,
      at: "node",
    },
    {
      on: "a union, whose type it looks for in them",
      select: (inner: string) => `node { any ${inner} }`,
      data: { node: { any: { __typename: "Node" } } },
      at: "node.any",
    },
  ])(
    "reads fragments that each spread the next one twice in a time that does not double, on $on",
    ({ select, data, at }) => {
      const depth = 200;
      const links = Array.from(
        { length: depth },
        (_, index) =>
          `fragment F${index} on Node { ...F${index + 1} ... { ...F${index + 1} } }`,
      );
      const source = `
        { ${select(`{ __typename ...F0 @defer(label: "a") }`)} }
        ${links.join("\n")}
        fragment F${depth} on Node { ... @defer(label: "b") { title } }
      `;

      expect(outlineResult(source, data)).toEqual({
        [`a at ${at}`]: { [`b at ${at}`]: {} },
      });
    },
  );
});
