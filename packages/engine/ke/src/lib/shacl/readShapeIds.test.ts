import { describe, expect, it } from "vitest";
import indexTurtle from "../../testing/indexTurtle.js";
import readShapeIds from "./readShapeIds.js";
import readShapes from "./readShapes.js";
import shacl12Profile from "./shacl12Profile.js";

/** The ids of a shapes graph's blank-node shapes, sorted. */
const blankIds = async (ttl: string) => {
  const graph = await indexTurtle(ttl);
  const model = readShapes(graph, shacl12Profile);
  return [...readShapeIds(graph, model).entries()]
    .filter(([key]) => key.startsWith("_:"))
    .map(([, id]) => id)
    .sort();
};

describe("readShapeIds", () => {
  it("reads every kind of target of a blank shape, without its blank labels", async () => {
    const ttl = `
      [] sh:targetNode ex:a, [] ; sh:targetClass ex:C ; sh:targetSubjectsOf ex:p ;
        sh:targetObjectsOf ex:q ; sh:targetWhere ex:W, [ sh:class ex:D ] ; sh:class ex:E .
      ex:W sh:class ex:F .`;
    const first = await blankIds(ttl);
    expect(first).toHaveLength(2);
    expect(await blankIds(ttl)).toEqual(first);
  });

  it("numbers blank shapes that say the same thing in the same place", async () => {
    const ids = await blankIds(`
      ex:S sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:minCount 1 ], [ sh:path ex:p ; sh:minCount 1 ] .`);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(`${ids[0]}-1`);
  });
});
