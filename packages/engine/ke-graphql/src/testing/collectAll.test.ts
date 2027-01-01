import { describe, expect, it } from "vitest";
import collectAll from "./collectAll.js";

describe("collectAll", () => {
  it("reads every item an async iterable yields, in order", async () => {
    const items = (async function* () {
      yield "a";
      yield "b";
    })();

    expect(await collectAll(items)).toEqual(["a", "b"]);
  });
});
