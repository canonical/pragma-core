import { describe, expect, it } from "vitest";
import checkPaged from "./checkPaged.js";
import type { ConformanceExecute, PagedTarget } from "./types.js";

const TARGET: PagedTarget = {
  label: "list",
  source: "query",
  variables: {},
  read: (data) => data.list,
};

/** A connection over `items`, paged as the contract states. */
const page = (items: readonly string[], first = 50, after?: string) => {
  const start = after === undefined ? 0 : items.indexOf(after) + 1;
  const window = items.slice(start, start + Math.min(first, 100));
  return {
    edges: window.map((uri) => ({ cursor: uri, node: { uri } })),
    pageInfo: {
      hasNextPage: start + window.length < items.length,
      endCursor: window.at(-1) ?? null,
    },
  };
};

const serving =
  (items: readonly string[]): ConformanceExecute =>
  async (_source, variables) => ({
    data: {
      list: page(
        items,
        variables?.first as number | undefined,
        variables?.after as string | undefined,
      ),
    },
  });

describe("checkPaged", () => {
  it("passes a connection that pages as the contract states", async () => {
    const items = Array.from({ length: 101 }, (_, index) => `i${index}`);
    expect(await checkPaged(serving(items), TARGET, items)).toEqual([]);
  });

  it("names each page that answers differently", async () => {
    const failures = await checkPaged(serving(["b", "a"]), TARGET, ["a", "b"]);
    expect(failures).toHaveLength(4);
    expect(failures[0]).toContain("list, the largest page: expected");
    expect(failures[2]).toContain("list, a cursor the list does not hold");
    expect(failures[3]).toContain("list, pages of 2");
  });

  it("names an empty page that holds items, and a cursor that does not restart", async () => {
    const items = ["a", "b", "c"];
    const sloppy: ConformanceExecute = async (_source, variables) => {
      const first = variables?.first as number | undefined;
      const after = variables?.after as string | undefined;
      return {
        data: {
          list:
            first === 0
              ? page(items, 1)
              : after !== undefined && !items.includes(after)
                ? page([])
                : page(items, first, after),
        },
      };
    };
    const failures = await checkPaged(sloppy, TARGET, items);
    expect(failures).toEqual([
      'list, an empty page: expected {"uris":[],"hasNextPage":true}, got {"uris":["a"],"hasNextPage":true}',
      'list, a cursor the list does not hold: expected {"uris":["a","b"],"hasNextPage":true}, got {"uris":[],"hasNextPage":false}',
    ]);
  });

  it("reports a provider error, a missing connection, and a walk that never ends", async () => {
    const failing: ConformanceExecute = async () => ({
      errors: [{ message: "boom" }],
    });
    expect(await checkPaged(failing, TARGET, ["a"])).toEqual(
      Array.from({ length: 5 }, () => "list: boom"),
    );
    const empty: ConformanceExecute = async () => ({ data: null });
    expect(await checkPaged(empty, TARGET, [])).toEqual(
      Array.from({ length: 5 }, () => "list: no connection"),
    );
    const endless: ConformanceExecute = async () => ({
      data: {
        list: {
          edges: [{ cursor: "a", node: { uri: "a" } }],
          pageInfo: { hasNextPage: true, endCursor: null },
        },
      },
    });
    const failures = await checkPaged(endless, TARGET, ["a"]);
    expect(failures.at(-1)).toBe(
      'list, pages of 2: expected ["a"], got ["a","a"]',
    );
  });
});
