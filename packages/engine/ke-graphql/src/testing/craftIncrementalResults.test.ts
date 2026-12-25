import { describe, expect, it } from "vitest";
import collectAll from "./collectAll.js";
import craftIncrementalResults from "./craftIncrementalResults.js";

describe("craftIncrementalResults", () => {
  it("answers the initial result given, then each payload given, in order", async () => {
    const initial = { data: { node: {} }, hasNext: true };
    const first = { completed: [{ id: "0" }], hasNext: true };
    const last = { hasNext: false };

    const results = craftIncrementalResults(initial, first, last);

    expect(results.initialResult).toBe(initial);
    expect(await collectAll(results.subsequentResults)).toEqual([first, last]);
  });
});
