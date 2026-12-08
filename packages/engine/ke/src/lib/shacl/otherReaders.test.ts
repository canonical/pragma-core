import { describe, expect, it } from "vitest";
import indexTurtle from "../../testing/indexTurtle.js";
import validateTurtle from "../../testing/validateTurtle.js";
import { RDFS } from "./constants.js";
import readShapes from "./readShapes.js";
import shacl12Profile from "./shacl12Profile.js";
import type { GraphIndex } from "./types.js";

const paths = (report: Awaited<ReturnType<typeof validateTurtle>>) =>
  report.results
    .map((result) => (result.path?.kind === "predicate" ? result.path.iri : ""))
    .sort();

describe("otherReaders", () => {
  describe("readClosed", () => {
    it("refuses properties outside the shape's paths and the ignored ones", async () => {
      const report = await validateTurtle(`
        ex:a ex:p 1 ; ex:q 2 ; ex:r 3 ; a ex:C .
        ex:s sh:targetNode ex:a ; sh:closed true ; sh:ignoredProperties ( rdf:type ) ;
          sh:property [ sh:path ex:p ] ; sh:property [ sh:path [ sh:inversePath ex:q ] ] .`);
      expect(paths(report)).toEqual([
        "http://example.org/q",
        "http://example.org/r",
      ]);
    });

    it("refuses every property of a shape without paths", async () => {
      const report = await validateTurtle(`
        ex:a ex:p 1 . ex:s sh:targetNode ex:a ; sh:closed true .`);
      expect(paths(report)).toEqual(["http://example.org/p"]);
    });

    it("ignores sh:ignoredProperties that is not a list", async () => {
      const report = await validateTurtle(`
        ex:a ex:p 1 . ex:s sh:targetNode ex:a ; sh:closed true ; sh:ignoredProperties ex:p .`);
      expect(paths(report)).toEqual(["http://example.org/p"]);
    });

    it("does nothing for sh:closed false", async () => {
      const report = await validateTurtle(`
        ex:a ex:p 1 . ex:s sh:targetNode ex:a ; sh:closed false .`);
      expect(report.conforms).toBe(true);
    });
  });

  describe("readClosedByTypes", () => {
    it("works out the allowed pairs only for a graph that uses them, once", async () => {
      const count = async (ttl: string) => {
        const graph = await indexTurtle(ttl);
        let calls = 0;
        const counting: GraphIndex = {
          ...graph,
          findSubjectsWith: (predicate) => {
            if (predicate === `${RDFS}subClassOf`) calls += 1;
            return graph.findSubjectsWith(predicate);
          },
        };
        readShapes(counting, shacl12Profile);
        return calls;
      };
      expect(
        await count(`ex:s sh:targetClass ex:C ; sh:property [ sh:path ex:p ] .
          ex:t sh:targetClass ex:C ; sh:closed true .`),
      ).toBe(0);
      expect(
        await count(`ex:s sh:targetClass ex:C ; sh:closed sh:ByTypes .
          ex:t sh:targetClass ex:D ; sh:closed sh:ByTypes .
          [] sh:property [ sh:path ex:p ] .`),
      ).toBe(1);
    });

    it("allows the properties the value node's types declare", async () => {
      const report = await validateTurtle(`
        ex:Root a rdfs:Class, sh:NodeShape ; sh:property [ sh:path ex:root ] ; sh:closed sh:ByTypes .
        ex:Sub a rdfs:Class ; rdfs:subClassOf ex:Root ; sh:property [ sh:path ex:sub ] .
        ex:Extra a sh:NodeShape ; sh:targetClass ex:Sub ; sh:node ex:More .
        ex:More sh:property [ sh:path ex:more ] .
        ex:a a ex:Sub ; ex:root 1 ; ex:sub 2 ; ex:more 3 ; ex:other 4 .
        ex:b a ex:Root ; ex:sub 5 .
        ex:More a rdfs:Class ; rdfs:subClassOf ex:More .`);
      expect(paths(report)).toEqual([
        "http://example.org/other",
        "http://example.org/sub",
      ]);
    });
  });

  it("readHasValue needs the term among the value nodes", async () => {
    const report = await validateTurtle(`
      ex:a ex:p 1 . ex:b ex:p 2 .
      ex:s sh:targetNode ex:a, ex:b ; sh:property [ sh:path ex:p ; sh:hasValue 1 ] .`);
    expect(report.results.map((result) => result.focus.value)).toEqual([
      "http://example.org/b",
    ]);
  });

  it("refuses to compare with a blank node", async () => {
    await expect(
      validateTurtle(`ex:s sh:targetNode ex:a ; sh:hasValue [] .`),
    ).rejects.toThrow("cannot be compared in a query");
  });

  it("readIn needs each value node in the list", async () => {
    const report = await validateTurtle(`
      ex:a ex:p 1, 2 .
      ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:in ( 1 ) ] .
      ex:t sh:targetNode ex:a ; sh:in () .`);
    expect(report.results.map((result) => result.value?.value).sort()).toEqual([
      "2",
      "http://example.org/a",
    ]);
    await expect(
      validateTurtle(`ex:s sh:targetNode ex:a ; sh:in 1 .`),
    ).rejects.toThrow("sh:in needs a list");
  });

  it("readRootClass needs classes at or below the roots", async () => {
    const report = await validateTurtle(`
      ex:Sub rdfs:subClassOf ex:Root .
      ex:s sh:targetNode ex:Root, ex:Sub, ex:Other, "lit" ; sh:rootClass ex:Root .
      ex:t sh:targetNode ex:Root ; sh:rootClass () .`);
    expect(report.results.map((result) => result.focus.value).sort()).toEqual([
      "http://example.org/Other",
      "http://example.org/Root",
      "lit",
    ]);
  });

  it("readUniqueValuesFor refuses values shared with another target node", async () => {
    const report = await validateTurtle(`
      ex:a a ex:C ; ex:id 1 ; ex:k 1 . ex:b a ex:C ; ex:id 1 ; ex:k 1 .
      ex:c a ex:C ; ex:id 1 ; ex:k 2 . ex:d a ex:C .
      ex:s sh:targetClass ex:C ; sh:uniqueValuesFor ( ex:id ex:k ) .
      ex:t sh:targetNode ex:e ; sh:node [ sh:uniqueValuesFor ex:id ] .
      ex:e ex:id 1 .`);
    expect(report.results.map((result) => result.focus.value).sort()).toEqual([
      "http://example.org/a",
      "http://example.org/b",
    ]);
  });
});
