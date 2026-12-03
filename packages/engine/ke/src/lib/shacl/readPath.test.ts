import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import readPath from "./readPath.js";

const EX = "http://example.org/";

/** Reads the path that is the value of `ex:s ex:path`. */
async function read(path: string) {
  const graph = await indexTurtle(`ex:s ex:path ${path} .`);
  const [node] = graph.findObjects(
    { termType: "NamedNode", value: `${EX}s` },
    `${EX}path`,
  );
  if (!node) throw new Error("no path");
  return readPath(graph, node);
}

describe("readPath", () => {
  it("reads every kind of path", async () => {
    expect(await read("ex:p")).toEqual({ kind: "predicate", iri: `${EX}p` });
    expect(
      await read(`( ex:p [ sh:alternativePath ( ex:q [ sh:inversePath ex:r ] ) ]
        [ sh:zeroOrMorePath ex:a ] [ sh:oneOrMorePath ex:b ] [ sh:zeroOrOnePath ex:c ] )`),
    ).toMatchObject({
      kind: "sequence",
      paths: [
        {},
        { kind: "alternative" },
        { kind: "zeroOrMore" },
        { kind: "oneOrMore" },
        { kind: "zeroOrOne" },
      ],
    });
  });

  it("reads a node that is both a list and another path as the sequence", async () => {
    expect(
      await read(
        `[ rdf:first ex:p ; rdf:rest ( ex:q ) ; sh:inversePath ex:r ]`,
      ),
    ).toMatchObject({
      kind: "sequence",
    });
  });

  it("refuses literals, short lists, unknown nodes and cycles", async () => {
    await expect(read(`"p"`)).rejects.toThrow(
      "not a well-formed property path",
    );
    await expect(read("( ex:p )")).rejects.toThrow("at least two paths");
    await expect(read("[ ex:other ex:p ]")).rejects.toThrow(
      "not a well-formed property path",
    );
    const graph = await indexTurtle(
      `ex:s ex:path _:loop . _:loop sh:inversePath _:loop .`,
    );
    const [loop] = graph.findObjects(
      { termType: "NamedNode", value: `${EX}s` },
      `${EX}path`,
    );
    expect(() => loop && readPath(graph, loop)).toThrow(
      "not a well-formed property path",
    );
  });
});
