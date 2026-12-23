// =============================================================================
// The documentation site's core lens operations, run against this provider:
// the check that a site's real operations, not only the contract's fields,
// execute against a provider written without the engine.
//
// The documents in src/testing/lensOperations/ are copies of the operation
// texts the site's Relay compiler emits for its four core lens queries, from
// canonical/pragma-web, apps/react/pragma-docs/src/relay/__generated__/:
// DefinitionsExplorerQuery.graphql.ts, StandardEntityQuery.graphql.ts,
// StandardsIndexQuery.graphql.ts and StandardsIndexPaginationQuery.graphql.ts
// (the "text" of each). They drift when the site changes an operation; the
// site's repository is to run its own live operations against this example,
// and these copies go then.
// =============================================================================

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { graphql } from "graphql";
import { describe, expect, it } from "vitest";
import {
  createExampleProvider,
  MULTILINGUAL_ENTITY_URI,
} from "../../lib/provider/index.js";

const DIRECTORY = join(
  dirname(fileURLToPath(import.meta.url)),
  "../lensOperations",
);

/** The class every lens that enumerates or looks a term up is pointed at. */
const CLASS = "metro:Station";

/** Variables for each operation, by operation name. */
const VARIABLES: Readonly<Record<string, Record<string, unknown>>> = {
  DefinitionsExplorerQuery: { uri: CLASS, hasTerm: true },
  StandardEntityQuery: { uri: MULTILINGUAL_ENTITY_URI, classUri: CLASS },
  StandardsIndexQuery: { classUri: CLASS, count: 5, cursor: null },
  StandardsIndexPaginationQuery: { classUri: CLASS, count: 5, cursor: null },
};

const operations = readdirSync(DIRECTORY)
  .filter((file) => file.endsWith(".graphql"))
  .map((file) => [
    file.replace(".graphql", ""),
    readFileSync(join(DIRECTORY, file), "utf8"),
  ]);

const run = (source: string, variableValues: Record<string, unknown>) => {
  const { schema, rootValue } = createExampleProvider();
  return graphql({ schema, source, rootValue, variableValues });
};

describe("the site's core lens operations", () => {
  it("are all here, each with its variables", () => {
    expect(operations.map(([name]) => name).sort()).toEqual(
      Object.keys(VARIABLES).sort(),
    );
  });

  it.each(operations)("%s executes and finds something", async (name, text) => {
    const result = await run(text as string, VARIABLES[name as string] ?? {});
    expect(result.errors?.map((error) => error.message) ?? []).toEqual([]);
    // Every root field coming back null would pass by looking nothing up.
    expect(
      Object.values(result.data ?? {}).some((value) => value !== null),
    ).toBe(true);
  });
});

describe("paging through a lens", () => {
  const text = Object.fromEntries(operations)
    .StandardsIndexPaginationQuery as string;

  interface Page {
    readonly edges: readonly {
      readonly cursor: string;
      readonly node: { readonly uri: string };
    }[];
    readonly pageInfo: {
      readonly endCursor: string | null;
      readonly hasNextPage: boolean;
    };
  }

  const fetchPage = async (cursor: string | null): Promise<Page> => {
    const result = await run(text, { classUri: CLASS, count: 5, cursor });
    expect(result.errors).toBeUndefined();
    const data = result.data as { ontologyClass: { instances: Page } };
    return data.ontologyClass.instances;
  };

  it("bonds every cursor to the IRI it pages over, and resumes after it", async () => {
    const first = await fetchPage(null);
    expect(first.edges).toHaveLength(5);
    expect(first.pageInfo.hasNextPage).toBe(true);
    expect(
      first.edges.map((edge) =>
        Buffer.from(edge.cursor, "base64").toString("utf-8"),
      ),
    ).toEqual(first.edges.map((edge) => edge.node.uri));
    const second = await fetchPage(first.pageInfo.endCursor);
    expect(second.edges.length).toBeGreaterThan(0);
    const firstUris = new Set(first.edges.map((edge) => edge.node.uri));
    expect(second.edges.some((edge) => firstUris.has(edge.node.uri))).toBe(
      false,
    );
  });
});
