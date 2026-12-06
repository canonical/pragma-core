import type { ConformanceExecute, PagedTarget } from "./types.js";

/** The largest page the contract allows. */
const MAX_PAGE_SIZE = 100;

/** The page the contract answers when `first` is omitted. */
const DEFAULT_PAGE_SIZE = 50;

/** How many items one page of the walk asks for. */
const WALK_PAGE_SIZE = 2;

/** A cursor no list holds. */
const UNKNOWN_CURSOR = "conformance-unknown-cursor";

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

const readUris = (page: Page): string[] =>
  page.edges.map((edge) => edge.node.uri);

/**
 * Check one connection of a provider against `expected`, the whole list it
 * must page over, in order:
 *
 * - the largest page answers its first 100 items and says whether more
 *   follow, and an omitted `first` answers 50;
 * - `first: 0` answers no item, and says whether any follow;
 * - a cursor the list does not hold starts again from the first item;
 * - pages of two, each starting after the last one's end cursor, answer the
 *   whole list and then stop.
 *
 * Returns one line per way the connection answers differently; an empty list
 * means it pages as the contract states.
 *
 * @note Impure: runs operations through `execute`.
 */
export default async function checkPaged(
  execute: ConformanceExecute,
  target: PagedTarget,
  expected: readonly string[],
): Promise<string[]> {
  const failures: string[] = [];
  const compare = (what: string, want: unknown, got: unknown) => {
    if (JSON.stringify(want) !== JSON.stringify(got)) {
      failures.push(
        `${target.label}, ${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`,
      );
    }
  };
  for (const [what, variables, size] of [
    ["the largest page", { first: 1000 }, MAX_PAGE_SIZE],
    ["the default page", {}, DEFAULT_PAGE_SIZE],
    ["an empty page", { first: 0 }, 0],
    [
      "a cursor the list does not hold",
      { first: WALK_PAGE_SIZE, after: UNKNOWN_CURSOR },
      WALK_PAGE_SIZE,
    ],
  ] as const) {
    const page = await runPage(execute, target, variables);
    if (typeof page === "string") {
      failures.push(page);
      continue;
    }
    compare(
      what,
      { uris: expected.slice(0, size), hasNextPage: expected.length > size },
      { uris: readUris(page), hasNextPage: page.pageInfo.hasNextPage },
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
    walked.push(...readUris(page));
    if (!page.pageInfo.hasNextPage) {
      break;
    }
    after = page.pageInfo.endCursor;
  }
  compare(`pages of ${WALK_PAGE_SIZE}`, expected, walked);
  return failures;
}
