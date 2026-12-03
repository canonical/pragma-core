import { describe, expect, it } from "vitest";
import readShapesGraph from "./readShapesGraph.js";

describe("readShapesGraph", () => {
  it("indexes the rows of its two queries, skipping incomplete ones", () => {
    const node = (value: string) => ({ termType: "NamedNode" as const, value });
    const graph = readShapesGraph((query) =>
      query.includes("reifies")
        ? [
            { r: node("r"), s: node("s"), p: node("p"), o: node("o") },
            { r: node("r") },
          ]
        : [{ s: node("s"), p: node("p"), o: node("o") }, { s: node("s") }],
    );
    expect(graph.findObjects(node("s"), "p")).toEqual([node("o")]);
    expect(graph.findReifiers(node("s"), "p", node("o"))).toEqual([node("r")]);
  });
});
