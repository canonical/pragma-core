// =============================================================================
// Which deferred fragments surround a deferred one, read from the document:
// through fields, aliases, named and inline fragments, and conditions.
// =============================================================================

import { buildSchema, parse, validateExecutionArgs } from "graphql";
import { describe, expect, it } from "vitest";
import findEnclosingFragments from "./findEnclosingFragments.js";

const schema = buildSchema(`
  directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT
  type Node { title: String child: Node children: [Node] }
  type Query { node: Node }
`);

const find = (
  source: string,
  pending: Parameters<typeof findEnclosingFragments>[1],
  variableValues: Record<string, unknown> = {},
) =>
  findEnclosingFragments(
    validateExecutionArgs({
      schema,
      document: parse(source),
      variableValues,
    }),
    pending,
  );

const INNER = { label: "inner", path: ["node"] };

describe("findEnclosingFragments", () => {
  it.each([
    {
      names: "no fragment around one written in the query",
      source: `{ node { ... @defer(label: "inner") { title } } }`,
      pending: INNER,
      found: [],
    },
    {
      names: "the fragments around one, the outer ones first",
      source: `
        { node { ...A @defer(label: "a") } }
        fragment A on Node { ...B @defer(label: "b") }
        fragment B on Node { ...C @defer(label: "inner") }
        fragment C on Node { title }
      `,
      pending: INNER,
      found: [
        { label: "a", path: ["node"] },
        { label: "b", path: ["node"] },
      ],
    },
    {
      names: "a fragment on an object above, at that object's own path",
      source: `
        { node { ... @defer(label: "a") { children { kid: child {
          ... @defer(label: "inner") { title }
        } } } } }
      `,
      pending: { label: "inner", path: ["node", "children", 3, "kid"] },
      found: [{ label: "a", path: ["node"] }],
    },
    {
      names: "a fragment on a list item, with the index of that item",
      source: `
        { node { children { ... @defer(label: "a") { child {
          ... @defer(label: "inner") { title }
        } } } } }
      `,
      pending: { label: "inner", path: ["node", "children", 3, "child"] },
      found: [{ label: "a", path: ["node", "children", 3] }],
    },
    {
      names: "a fragment on the root",
      source: `
        { ... @defer(label: "a") { node { ... @defer(label: "inner") { title } } } }
      `,
      pending: INNER,
      found: [{ label: "a", path: [] }],
    },
    {
      names: "each fragment that holds the same one, once",
      source: `
        { node { ...A @defer(label: "a") ...B @defer(label: "b") } }
        fragment A on Node { ...C }
        fragment B on Node { ...C ...C }
        fragment C on Node { ... @defer(label: "inner") { title } }
      `,
      pending: INNER,
      found: [
        { label: "a", path: ["node"] },
        { label: "b", path: ["node"] },
      ],
    },
    {
      names: "one that surrounds two others, once",
      source: `
        { node { ... @defer(label: "a") {
          ... @defer(label: "b") { ...C }
          ... @defer(label: "c") { ...C }
        } } }
        fragment C on Node { ... @defer(label: "inner") { title } }
      `,
      pending: INNER,
      found: [
        { label: "a", path: ["node"] },
        { label: "b", path: ["node"] },
        { label: "c", path: ["node"] },
      ],
    },
    {
      names: "a fragment without a label",
      source: `{ node { ... @defer { ... @defer(label: "inner") { title } } } }`,
      pending: INNER,
      found: [{ path: ["node"] }],
    },
    {
      names: "what surrounds a fragment without a label",
      source: `{ node { ... @defer(label: "a") { ... @defer { title } } } }`,
      pending: { path: ["node"] },
      found: [{ label: "a", path: ["node"] }],
    },
    {
      names: "nothing for a fragment the operation does not have there",
      source: `
        { node { title ... @defer(label: "a") { ... @defer(label: "inner") { title } } } }
      `,
      pending: { label: "inner", path: ["node", "title"] },
      found: [],
    },
    {
      names: "nothing in a fragment the document does not define",
      source: `{ node { ...Absent @defer(label: "a") } }`,
      pending: INNER,
      found: [],
    },
  ])("finds $names", ({ source, pending, found }) => {
    expect(find(source, pending)).toEqual(found);
  });

  it.each([
    { names: "@defer", on: { deferred: true }, found: true },
    { names: "@defer", on: { deferred: false }, found: false },
    { names: "@skip", on: { skipped: true }, found: false },
    { names: "@include", on: { included: false }, found: false },
  ])(
    "follows the condition of $names when the variables are $on",
    ({ on, found }) => {
      const source = `
        query ($deferred: Boolean! = true, $skipped: Boolean! = false, $included: Boolean! = true) {
          node { ... @defer(label: "a", if: $deferred) {
            ... @skip(if: $skipped) { ... @include(if: $included) {
              ... @defer(label: "inner") { title }
            } }
          } }
        }
      `;

      expect(find(source, INNER, on)).toEqual(
        found ? [{ label: "a", path: ["node"] }] : [],
      );
    },
  );

  it("answers none when the arguments are not valid", () => {
    expect(find("{ node { title } } { node { title } }", INNER)).toEqual([]);
  });

  it("reads fragments that each spread the next one twice in a time that does not double", () => {
    const depth = 200;
    const links = Array.from(
      { length: depth },
      (_, index) =>
        `fragment F${index} on Node { ...F${index + 1} ... { ...F${index + 1} } }`,
    );
    const source = `
      { node { ...F0 @defer(label: "a") } }
      ${links.join("\n")}
      fragment F${depth} on Node { ... @defer(label: "inner") { title } }
    `;

    expect(find(source, INNER)).toEqual([{ label: "a", path: ["node"] }]);
  });
});
