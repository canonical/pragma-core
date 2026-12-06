import { describe, expect, it } from "vitest";
import checkCorpusLists from "./checkCorpusLists.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";

describe("checkCorpusLists", () => {
  it("reports a class or a namespace the provider does not know", async () => {
    const failures = await checkCorpusLists(async () => ({
      data: { ontologyClass: null, ontology: null, node: null },
    }));
    expect(failures.length).toBeGreaterThan(0);
    expect(
      failures.every(
        (failure) =>
          failure.endsWith("no connection") || failure.endsWith("no node"),
      ),
    ).toBe(true);
    expect(failures).toContain(
      `${CONFORMANCE_CORPUS.namespace}a fields: no node`,
    );
  });

  it("names the error a provider gives for an instance's fields", async () => {
    const failures = await checkCorpusLists(async () => ({
      errors: [{ message: "boom" }],
    }));
    expect(failures).toContain(`${CONFORMANCE_CORPUS.namespace}a fields: boom`);
  });

  it("reads a class's properties by field name, in its instance's field order", async () => {
    const sources: string[] = [];
    const failures = await checkCorpusLists(async (source) => {
      sources.push(source);
      return source.includes("ConformanceFields")
        ? { data: { node: { _meta: { fields: [] } } } }
        : {
            data: {
              ontologyClass: {
                list: {
                  edges: [],
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
              ontology: null,
            },
          };
    });
    expect(
      sources.some((source) => source.includes("node { uri: name }")),
    ).toBe(true);
    // Every class list but the ones the corpus expects to be non-empty passes.
    expect(
      failures.some((failure) =>
        failure.startsWith(`${CONFORMANCE_CORPUS.namespace}Thing properties`),
      ),
    ).toBe(false);
  });
});
