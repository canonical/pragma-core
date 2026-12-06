/**
 * Checking one connection of a provider against the full list it must page
 * over: the largest page, the default page, and a walk through small pages by
 * cursor must each answer that list's items, in its order.
 */

import type { ConformanceExecute } from "./types.js";

/** The largest page the contract allows. */
export const MAX_PAGE_SIZE = 100;

/** The page the contract answers when `first` is omitted. */
export const DEFAULT_PAGE_SIZE = 50;

/** How many items one page of the walk asks for. */
const WALK_PAGE_SIZE = 2;

/** One page of a connection, as the operations select it. */
interface Page {
  readonly edges: readonly {
    readonly cursor: string;
    readonly node: { readonly uri: string };
  }[];
  readonly pageInfo: {
    readonly hasNextPage: boolean;
    readonly endCursor: string | null;
  };
}

/** The selection every paged operation makes of its connection. */
export const PAGE_SELECTION =
  "edges { cursor node { uri } } pageInfo { hasNextPage endCursor }";

/** How to reach one connection: its operation, variables and where it sits. */
export interface PagedTarget {
  /** What the failures name. */
  readonly label: string;
  /**
   * An operation that declares `$first: Int` and `$after: String`, passes them
   * to the connection, and selects it with {@link PAGE_SELECTION}.
   */
  readonly source: string;
  readonly variables: Readonly<Record<string, unknown>>;
  /** The connection in the result's data, or null when it is missing. */
  readonly read: (data: Readonly<Record<string, unknown>>) => unknown;
}

/** Run one page, and return it or the reason it failed. */
const runPage = async (
  execute: ConformanceExecute,
  target: PagedTarget,
  variables: Readonly<Record<string, unknown>>,
): Promise<Page | string> => {
  const result = await execute(target.source, {
    ...target.variables,
    ...variables,
  });
  const errors = (result.errors ?? []).map((error) => error.message);
  const page =
    result.data === null || result.data === undefined
      ? null
      : (target.read(result.data) as Page | null);
  return errors.length > 0 || page === null
    ? `${target.label}: ${errors.join("; ") || "no connection"}`
    : page;
};

const urisOf = (page: Page): string[] =>
  page.edges.map((edge) => edge.node.uri);

/**
 * Check one connection against `expected`, the whole list in order: the
 * largest page answers its first {@link MAX_PAGE_SIZE} items and says whether
 * more follow, an omitted `first` answers {@link DEFAULT_PAGE_SIZE}, and
 * pages of two, each starting after the last one's end cursor, answer the
 * whole list and then stop.
 *
 * Returns one line per way the connection answers differently; an empty list
 * means it pages as the contract states.
 *
 * @note Impure: runs operations through `execute`.
 */
export const checkPaged = async (
  execute: ConformanceExecute,
  target: PagedTarget,
  expected: readonly string[],
): Promise<string[]> => {
  const failures: string[] = [];
  const compare = (what: string, want: unknown, got: unknown) => {
    if (JSON.stringify(want) !== JSON.stringify(got)) {
      failures.push(
        `${target.label}, ${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
      );
    }
  };
  for (const [what, first, size] of [
    ["the largest page", 1000, MAX_PAGE_SIZE],
    ["the default page", undefined, DEFAULT_PAGE_SIZE],
  ] as const) {
    const page = await runPage(
      execute,
      target,
      first === undefined ? {} : { first },
    );
    if (typeof page === "string") {
      failures.push(page);
      continue;
    }
    compare(
      what,
      { uris: expected.slice(0, size), hasNextPage: expected.length > size },
      { uris: urisOf(page), hasNextPage: page.pageInfo.hasNextPage },
    );
  }
  const walked: string[] = [];
  let after: string | null = null;
  // One page more than the list needs, so a provider that never stops fails.
  for (let turn = 0; turn <= expected.length / WALK_PAGE_SIZE + 1; turn += 1) {
    const page = await runPage(
      execute,
      target,
      after === null
        ? { first: WALK_PAGE_SIZE }
        : { first: WALK_PAGE_SIZE, after },
    );
    if (typeof page === "string") {
      failures.push(page);
      return failures;
    }
    walked.push(...urisOf(page));
    if (!page.pageInfo.hasNextPage) {
      break;
    }
    after = page.pageInfo.endCursor;
  }
  compare(`pages of ${WALK_PAGE_SIZE}`, expected, walked);
  return failures;
};
