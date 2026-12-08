import { describe, expect, it } from "vitest";
import checkCorpusSlots from "./checkCorpusSlots.js";
import { CONFORMANCE_CORPUS } from "./corpus.js";

describe("checkCorpusSlots", () => {
  it("names every required node a provider cannot answer", async () => {
    const failures = await checkCorpusSlots(async () => ({
      errors: [{ message: "boom" }],
    }));
    expect(failures).toEqual(
      Object.keys(CONFORMANCE_CORPUS.required).map((iri) => `${iri}: boom`),
    );
  });

  it("asks an option's nodes only when the option is named", async () => {
    const asked: unknown[] = [];
    await checkCorpusSlots(
      async (_source, variables) => {
        asked.push(variables?.id);
        return { data: { node: null } };
      },
      { optional: ["localNameTiers"] },
    );
    expect(asked).toEqual([
      ...Object.keys(CONFORMANCE_CORPUS.required),
      ...Object.keys(CONFORMANCE_CORPUS.optional.localNameTiers),
    ]);
  });
});
