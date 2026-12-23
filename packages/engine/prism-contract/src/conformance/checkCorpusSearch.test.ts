import { describe, expect, it } from "vitest";
import checkCorpusSearch from "./checkCorpusSearch.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";

const EMPTY_PAGE = {
  edges: [],
  pageInfo: { hasNextPage: false, endCursor: null },
};

describe("checkCorpusSearch", () => {
  it("reports a provider that accepts a negative page size", async () => {
    const failures = await checkCorpusSearch(async () => ({
      data: { search: EMPTY_PAGE },
    }));
    expect(failures).toContain(
      "search(first: -1): expected an error, got none",
    );
  });

  it("names each search by its text and language", async () => {
    const failures = await checkCorpusSearch(async () => ({
      errors: [{ message: "boom" }],
    }));
    const languages = CONFORMANCE_CORPUS.search.filter(
      (search) => search.lang !== undefined,
    );
    expect(languages.length).toBeGreaterThan(0);
    expect(failures).toContain('search(text: "classé", lang: "fr"): boom');
    expect(failures).not.toContain(
      "search(first: -1): expected an error, got none",
    );
  });
});
