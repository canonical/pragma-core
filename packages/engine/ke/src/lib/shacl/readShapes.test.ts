import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import readShapes from "./readShapes.js";
import shacl12Profile from "./shacl12Profile.js";

describe("readShapes", () => {
  it("finds shapes by class, targets, parameters and shape-valued parameters", async () => {
    const graph = await indexTurtle(`
      ex:MyShape rdfs:subClassOf sh:NodeShape . ex:byClass a ex:MyShape .
      ex:Loop rdfs:subClassOf ex:MyShape . ex:MyShape rdfs:subClassOf ex:Loop .
      ex:byTarget sh:targetClass ex:C .
      ex:byParameter sh:minLength 1 .
      ex:holder sh:node ex:byValue ; sh:or ( ex:byList ) .`);
    const keys = [...readShapes(graph, shacl12Profile).keys()].sort();
    expect(keys).toEqual(
      ["byClass", "byList", "byParameter", "byTarget", "byValue", "holder"].map(
        (name) => `<http://example.org/${name}>`,
      ),
    );
  });

  it("reads severity, messages, path, deactivation and properties", async () => {
    const graph = await indexTurtle(`
      ex:s sh:severity sh:Warning ; sh:message "m" ; sh:deactivated true ;
        sh:property ex:p, ex:q {| sh:deactivated true |} .
      ex:p sh:path ex:prop ; sh:minCount 1 .`);
    const shapes = readShapes(graph, shacl12Profile);
    expect(shapes.get("<http://example.org/s>")).toMatchObject({
      deactivated: true,
      properties: ["<http://example.org/p>"],
    });
    expect(shapes.get("<http://example.org/p>")).toMatchObject({
      path: { kind: "predicate", iri: "http://example.org/prop" },
      constraints: [
        { severity: "http://www.w3.org/ns/shacl#Violation", messages: [] },
      ],
    });
  });

  it("refuses recursive shapes, naming the cycle", async () => {
    const graph = await indexTurtle(
      `ex:a sh:node ex:b . ex:b sh:property [ sh:path ex:p ; sh:node ex:a ] .`,
    );
    expect(() => readShapes(graph, shacl12Profile)).toThrow(
      /recursive shapes are not supported: .* → .* → /,
    );
    const where = await indexTurtle(`ex:a sh:targetWhere ex:a .`);
    expect(() => readShapes(where, shacl12Profile)).toThrow("recursive shapes");
  });
});
