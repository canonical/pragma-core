import { describe, expect, it } from "vitest";
import indexTurtle from "../../testing/indexTurtle.js";
import readShapeIds from "./readShapeIds.js";
import readShapes from "./readShapes.js";
import shacl12Profile from "./shacl12Profile.js";

/** The ids of a shapes graph's blank-node shapes, sorted. */
const blankIds = async (ttl: string) => {
  const graph = await indexTurtle(ttl);
  const model = readShapes(graph, shacl12Profile);
  return [...(await readShapeIds(graph, model)).entries()]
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

  it("tells apart shapes that differ only in their messages or hints, on every load", async () => {
    const ttl = `
      ex:S sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:minCount 1 ; sh:message "one" ],
                    [ sh:path ex:p ; sh:minCount 1 ; sh:message "two" ],
                    [ sh:path ex:p ; sh:minCount 1 ; sh:name "Pee" ] .`;
    const first = await blankIds(ttl);
    expect(new Set(first).size).toBe(3);
    expect(first.some((id) => id.includes("-"))).toBe(false);
    for (let load = 0; load < 3; load++) {
      expect(await blankIds(ttl)).toEqual(first);
    }
  });

  it("gives a blank shape held by two shapes one id, whichever is written first", async () => {
    // The digest reads the ids of the parents sorted, not in triple order.
    const one = "ex:S sh:targetNode ex:a ; sh:property _:held .";
    const other = "ex:T sh:targetNode ex:b ; sh:property _:held .";
    const held = "_:held sh:path ex:p ; sh:minCount 1 .";
    const ids = await blankIds(`${one}\n${other}\n${held}`);
    expect(ids).toEqual(["urn:ke:shape:75c0be1a4b04d8bdaf9a298310607456"]);
    expect(await blankIds(`${other}\n${one}\n${held}`)).toEqual(ids);
  });

  it("gives a blank shape, a shape nested in it and a repeated shape these ids", async () => {
    // The ids are stored by whoever reads them, so they are held as written:
    // a change here changes the id of every blank shape of every graph.
    expect(
      await blankIds(`
      ex:S sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:minCount 1 ; sh:message "né" ;
                      sh:property [ sh:path ex:q ; sh:maxCount 1 ] ],
                    [ sh:path ex:r ; sh:minCount 1 ], [ sh:path ex:r ; sh:minCount 1 ] .`),
    ).toEqual([
      "urn:ke:shape:3ef54dbc8abf900f082225ebc80b1e1c",
      "urn:ke:shape:3ef54dbc8abf900f082225ebc80b1e1c-1",
      "urn:ke:shape:57d924b7ab7f84a0b29828f80b5799e4",
      "urn:ke:shape:7733dcf054f8409a89ec2e2797246a77",
    ]);
  });
});
