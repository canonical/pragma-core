/**
 * Regression: a deferred fragment that completes an object the query already
 * holds must reach Relay at the path of the fragment, not at that object's.
 *
 * With `tier { a }` in the query and `tier { a b }` in the fragment, graphql
 * gives only `b`, at the path of `tier`. Before the fix the payload was handed
 * on at that deeper path under the fragment's label. Relay waits for the label
 * at the fragment's own path, so it never applied the payload, and `b` was lost
 * without an error.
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
  type Tier { a: String b: String }
  type Item { tier: Tier }
  type Query { item: Item }
`);
const item = schema.getQueryType()?.getFields().item;
assertPresent(item, "Query.item");
item.resolve = () => ({ tier: { a: "A", b: "B" } });

describe("regression 0002 — a deferred payload is at the fragment's path", () => {
  it("holds the shared object whole, at the path of the fragment", async () => {
    const result = await executeLocal({
      schema,
      source: `
        { item { tier { a } ...F @defer(label: "f") } }
        fragment F on Item { tier { a b } }
      `,
      contextValue: {} as CompilerContext,
    });

    const deferred = (await collectAll(adaptToRelayPayloads(result))).slice(1);

    expect(deferred).toEqual([
      {
        path: ["item"],
        label: "f",
        data: { tier: { a: "A", b: "B" } },
        extensions: { is_final: true },
      },
    ]);
  });
});
