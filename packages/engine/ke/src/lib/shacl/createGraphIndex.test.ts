import { describe, expect, it } from "vitest";
import createGraphIndex from "./createGraphIndex.js";

const node = (value: string) => ({ termType: "NamedNode" as const, value });

describe("createGraphIndex", () => {
  const graph = createGraphIndex(
    [
      { subject: node("s"), predicate: node("p"), object: node("o1") },
      { subject: node("s"), predicate: node("p"), object: node("o2") },
      { subject: node("t"), predicate: node("p"), object: node("o1") },
    ],
    [
      {
        reifier: node("r1"),
        subject: node("s"),
        predicate: "p",
        object: node("o1"),
      },
      {
        reifier: node("r2"),
        subject: node("s"),
        predicate: "p",
        object: node("o1"),
      },
    ],
  );

  it("finds objects, subjects and subjects with a predicate", () => {
    expect(graph.findObjects(node("s"), "p")).toHaveLength(2);
    expect(graph.findSubjects("p", node("o1"))).toHaveLength(2);
    expect(graph.findSubjectsWith("p")).toHaveLength(2);
    expect(graph.findObjects(node("x"), "p")).toEqual([]);
    expect(graph.findSubjectsWith("q")).toEqual([]);
  });

  it("finds the reifiers of a triple", () => {
    expect(graph.findReifiers(node("s"), "p", node("o1"))).toHaveLength(2);
    expect(graph.findReifiers(node("s"), "p", node("o2"))).toEqual([]);
  });

  it("returns copies that callers may change", () => {
    graph.findObjects(node("s"), "p").pop();
    graph.findSubjects("p", node("o1")).pop();
    graph.findReifiers(node("s"), "p", node("o1")).pop();
    expect(graph.findObjects(node("s"), "p")).toHaveLength(2);
    expect(graph.findSubjects("p", node("o1"))).toHaveLength(2);
    expect(graph.findReifiers(node("s"), "p", node("o1"))).toHaveLength(2);
  });
});
