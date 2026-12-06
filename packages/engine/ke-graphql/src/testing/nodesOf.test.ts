import { describe, expect, it } from "vitest";
import nodesOf from "./nodesOf.js";

describe("nodesOf", () => {
  it("reads the nodes of a connection's edges, in order", () => {
    expect(
      nodesOf<{ uri: string }>({
        edges: [{ node: { uri: "a" } }, { node: { uri: "b" } }],
      }),
    ).toEqual([{ uri: "a" }, { uri: "b" }]);
  });
});
