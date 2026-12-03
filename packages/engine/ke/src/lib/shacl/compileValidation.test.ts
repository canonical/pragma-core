import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import compileValidation from "./compileValidation.js";
import readShapes from "./readShapes.js";
import shacl12Profile from "./shacl12Profile.js";

/** Compiles the shapes of a Turtle graph. */
async function compile(ttl: string, focus?: string[]) {
  const shapes = readShapes(await indexTurtle(ttl), shacl12Profile);
  return compileValidation(shapes, { disallowed: () => true, focus });
}

describe("compileValidation", () => {
  it("compiles one query per shape with focus nodes, and one per SPARQL constraint", async () => {
    const queries = await compile(`
      ex:s sh:targetNode ex:a ; sh:minLength 1 ; sh:maxLength 3 ;
        sh:sparql [ sh:select "SELECT $this WHERE {}" ] .
      ex:holder sh:node [ sh:minLength 1 ] .`);
    expect(
      queries.map((query) => [
        query.shape.term.value,
        query.sparql,
        query.constraints.length,
      ]),
    ).toContainEqual(["http://example.org/s", false, 2]);
    expect(queries.filter((query) => query.sparql)).toHaveLength(1);
    expect(
      queries.some((query) => query.shape.term.termType === "BlankNode"),
    ).toBe(false);
  });

  it("skips deactivated shapes and routes through them", async () => {
    const queries = await compile(`
      ex:s sh:targetNode ex:a ; sh:deactivated true ; sh:property [ sh:path ex:p ; sh:minCount 1 ] .`);
    expect(queries).toEqual([]);
  });

  it("restricts the focus nodes to the given IRIs", async () => {
    const [query] = await compile(
      `ex:s sh:targetNode ex:a ; sh:minLength 1 .`,
      ["http://example.org/a"],
    );
    expect(query?.query).toContain(
      "VALUES ?ke_focus { <http://example.org/a> }",
    );
  });

  it("declares the prefixes SPARQL constraints use", async () => {
    const queries = await compile(`
      ex:o sh:declare [ sh:prefix "ex" ; sh:namespace "http://example.org/" ] .
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:prefixes ex:o ; sh:select "SELECT $this WHERE { $this ex:p 1 }" ] .`);
    expect(
      queries[0]?.query.startsWith("PREFIX ex: <http://example.org/>"),
    ).toBe(true);
  });
});
