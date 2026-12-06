import { describe, expect, it } from "vitest";
import { checkCorpusLists } from "./checkCorpusLists.js";
import { checkCorpusSearch } from "./checkCorpusSearch.js";
import { checkPaged, type PagedTarget } from "./checkPaged.js";
import type { ConformanceExecute } from "./types.js";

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
    expect(failures).toHaveLength(3);
    expect(failures[0]).toContain("list, the largest page: expected");
    expect(failures[2]).toContain("list, pages of 2");
  });

  it("reports a provider error, a missing connection, and a walk that never ends", async () => {
    const failing: ConformanceExecute = async () => ({
      errors: [{ message: "boom" }],
    });
    expect(await checkPaged(failing, TARGET, ["a"])).toEqual([
      "list: boom",
      "list: boom",
      "list: boom",
    ]);
    const empty: ConformanceExecute = async () => ({ data: null });
    expect(await checkPaged(empty, TARGET, [])).toEqual([
      "list: no connection",
      "list: no connection",
      "list: no connection",
    ]);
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

describe("checkCorpusSearch", () => {
  it("reports a provider that accepts a negative page size", async () => {
    const failures = await checkCorpusSearch(async () => ({
      data: { search: page([]) },
    }));
    expect(failures).toContain(
      "search(first: -1): expected an error, got none",
    );
  });
});

describe("checkCorpusLists", () => {
  it("reports a class or a namespace the provider does not know", async () => {
    const failures = await checkCorpusLists(async () => ({
      data: { ontologyClass: null, ontology: null },
    }));
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((failure) => failure.endsWith("no connection"))).toBe(
      true,
    );
  });
});
