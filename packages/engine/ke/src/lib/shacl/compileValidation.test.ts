import { describe, expect, it } from "vitest";
import indexTurtle from "../../testing/indexTurtle.js";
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
        query.kind,
        query.constraints.length,
      ]),
    ).toContainEqual(["http://example.org/s", "core", 2]);
    expect(queries.filter((query) => query.kind === "sparql")).toHaveLength(1);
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

  it("writes the prefixed names of SPARQL constraints out, with no prologue", async () => {
    const queries = await compile(`
      ex:o sh:declare [ sh:prefix "ex" ; sh:namespace "http://example.org/" ] .
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:prefixes ex:o ; sh:select "SELECT $this WHERE { $this ex:p 1 }" ] .`);
    expect(queries[0]?.query).toMatch(/^SELECT /);
    expect(queries[0]?.query).toContain("<http://example.org/p> 1");
  });

  it("refuses focus IRIs a query cannot name", async () => {
    for (const iri of [
      "http://example.org/a> <http://example.org/b",
      "http://example.org/a b",
      "http://example.org/{a}",
      "http://example.org/`a`",
    ]) {
      await expect(
        compile(`ex:s sh:targetNode ex:a ; sh:minLength 1 .`, [iri]),
      ).rejects.toThrow("is not an IRI a query can name");
    }
  });

  it("writes a shape reached twice for the same node once", async () => {
    const depth = 18;
    const chain = Array.from(
      { length: depth },
      (_, i) => `ex:S${i} sh:and ( ex:S${i + 1} ex:S${i + 1} ) .`,
    ).join("\n");
    const started = performance.now();
    const queries = await compile(
      `ex:Top sh:targetNode ex:a ; sh:node ex:S0 .\n${chain}\nex:S${depth} sh:datatype xsd:string .`,
    );
    expect(performance.now() - started).toBeLessThan(1000);
    expect(
      Math.max(...queries.map((query) => query.query.length)),
    ).toBeLessThan(10_000);
  });

  it("refuses a query that grows past its limit", async () => {
    const depth = 16;
    const chain = Array.from(
      { length: depth },
      (_, i) =>
        `ex:S${i} sh:and ( ex:A${i} ex:B${i} ) .
        ex:A${i} sh:property [ sh:path ex:p ; sh:node ex:S${i + 1} ] .
        ex:B${i} sh:property [ sh:path ex:q ; sh:node ex:S${i + 1} ] .`,
    ).join("\n");
    await expect(
      compile(
        `ex:Top sh:targetNode ex:a ; sh:node ex:S0 .\n${chain}\nex:S${depth} sh:datatype xsd:string .`,
      ),
    ).rejects.toThrow("characters of SPARQL");
  });

  it("adds a query for each nested SPARQL constraint that can report a failure", async () => {
    const queries = await compile(`
      ex:s sh:targetNode ex:a ; sh:node ex:n ; sh:or ( ex:n ex:m ) .
      ex:n sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .
      ex:m sh:sparql [ sh:select "SELECT $this WHERE { }" ] .`);
    expect(
      queries
        .filter((query) => query.kind === "failure")
        .map((query) => query.shape.term.value),
    ).toEqual(["http://example.org/n"]);
  });
});
