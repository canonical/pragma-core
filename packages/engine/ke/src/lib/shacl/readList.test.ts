import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import readList from "./readList.js";

const node = (value: string) => ({
  termType: "NamedNode" as const,
  value: `http://example.org/${value}`,
});

describe("readList", async () => {
  const graph = await indexTurtle(`
    ex:list ex:is ( 1 2 ) .
    ex:open rdf:first 1 .
    ex:loop rdf:first 1 ; rdf:rest ex:loop .
    ex:lit rdf:first 1 ; rdf:rest "x" .
    ex:twice rdf:first 1, 2 ; rdf:rest rdf:nil .`);

  it("reads the members of a list", () => {
    const [list] = graph.findObjects(node("list"), "http://example.org/is");
    expect(list && readList(graph, list)?.map((term) => term.value)).toEqual([
      "1",
      "2",
    ]);
  });

  it("reads rdf:nil as the empty list", () => {
    expect(
      readList(graph, {
        termType: "NamedNode",
        value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#nil",
      }),
    ).toEqual([]);
  });

  it("refuses open, cyclic, literal-ended and ambiguous chains", () => {
    for (const name of ["open", "loop", "lit", "twice"]) {
      expect(readList(graph, node(name))).toBeUndefined();
    }
  });

  it("refuses rdf:nil when it has members", async () => {
    const withNil = await indexTurtle(`rdf:nil rdf:first 1 .`);
    expect(
      readList(withNil, {
        termType: "NamedNode",
        value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#nil",
      }),
    ).toBeUndefined();
  });
});
