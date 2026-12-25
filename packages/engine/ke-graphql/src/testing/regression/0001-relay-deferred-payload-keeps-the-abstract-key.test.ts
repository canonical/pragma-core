/**
 * Regression: the payload for Relay of a deferred fragment must hold the keys
 * by which Relay knows that an object implements an interface.
 *
 * relay-compiler adds `__isTitled: __typename` to every `... on Titled`. When
 * the query and its deferred fragment both had one, graphql left the key out
 * of the deferred payload, since the initial result held it. Before the fix
 * that payload was handed on as it was: Relay took the missing key for "this
 * type does not implement Titled", recorded so for the type, and dropped the
 * fields below it without an error.
 */

import { buildSchema } from "graphql";
import { describe, expect, it } from "vitest";
import {
  adaptToRelayPayloads,
  executeLocal,
} from "../../lib/execution/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import { assertPresent, collectAll } from "../index.js";

const schema = buildSchema(`
  directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT
  interface Titled { title: String summary: String }
  type Item implements Titled { title: String summary: String }
  union Entry = Item
  type Query { entry: Entry }
`);
const entry = schema.getQueryType()?.getFields().entry;
assertPresent(entry, "Query.entry");
entry.resolve = () => ({ __typename: "Item", title: "T", summary: "S" });

describe("regression 0001 — a deferred payload keeps the abstract key", () => {
  it("repeats the key that the initial result already held", async () => {
    const result = await executeLocal({
      schema,
      source: `
        { entry { __typename ... on Titled { __isTitled: __typename title } ...F @defer(label: "f") } }
        fragment F on Entry { ... on Titled { __isTitled: __typename summary } }
      `,
      contextValue: {} as CompilerContext,
    });

    const deferred = (await collectAll(adaptToRelayPayloads(result))).at(-1);

    expect(deferred?.data).toMatchObject({ __isTitled: "Item", summary: "S" });
  });
});
