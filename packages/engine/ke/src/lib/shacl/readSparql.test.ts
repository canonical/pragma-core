import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

describe("readSparql", () => {
  it("reports one result per solution, with the focus as default value", async () => {
    const report = await validateTurtle(`
      ex:a ex:p 1, 2 .
      ex:s sh:targetNode ex:a ; sh:sparql [
        sh:message "{$this} has {?value}" ;
        sh:select "SELECT ?this ?value WHERE { $this ex:p ?value }" ;
        sh:prefixes ex:ontology ] .
      ex:t sh:targetNode ex:a ; sh:sparql [
        sh:select "SELECT * WHERE { $this ?p ?o FILTER(?p = <http://example.org/p>) }" ] .
      ex:ontology sh:declare [ sh:prefix "ex" ; sh:namespace "http://example.org/"^^xsd:anyURI ] .`);
    const messages = report.results.flatMap((result) =>
      result.messages.map((message) => message.value),
    );
    expect(messages.sort()).toEqual([
      "http://example.org/a has 1",
      "http://example.org/a has 2",
    ]);
    expect(
      report.results.filter(
        (result) => result.value?.value === "http://example.org/a",
      ),
    ).toHaveLength(2);
  });

  it("widens the projection, substitutes the shape and the path, and reads ?path and ?message", async () => {
    const report = await validateTurtle(`
      PREFIX ex: <http://example.org/>
      ex:a ex:p ex:b . ex:b ex:q 1 .
      ex:s a sh:NodeShape ; sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:sparql [
          sh:select """# a comment
            PREFIX ex: <http://example.org/>
            PREFIX : <http://example.org/>
            BASE <http://example.org/>
            SELECT ?value ?message WHERE { $this $PATH ?value BIND("bad" AS ?message) }""" ] ] .
      ex:t sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT DISTINCT ?path WHERE { $this ?path ?v FILTER(?path != $currentShape) }""" ] .`);
    expect(
      report.results.map((result) => result.messages[0]?.value ?? result.path),
    ).toContainEqual("bad");
    expect(
      report.results.find(
        (result) => result.sourceShape.value === "http://example.org/t",
      )?.path,
    ).toEqual({
      kind: "predicate",
      iri: "http://example.org/p",
    });
  });

  it("skips deactivated constraints", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:deactivated true ; sh:select "SELECT $this WHERE {}" ] .`);
    expect(report.conforms).toBe(true);
  });

  it("refuses queries it cannot run", async () => {
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:message "x" ] .`,
      ),
    ).rejects.toThrow("has no sh:select");
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "ASK {}" ] .`,
      ),
    ).rejects.toThrow("is not a SELECT query");
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this WHERE { MINUS { $this ?p ?o } }" ] .`,
      ),
    ).rejects.toThrow("uses");
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this (true AS ?failure) WHERE {}" ] .`,
      ),
    ).rejects.toThrow("reported a failure");
  });
});
