import { describe, expect, it } from "vitest";
import validateTurtle from "../../testing/validateTurtle.js";

/** The focus nodes of a report's results. */
const foci = (report: Awaited<ReturnType<typeof validateTurtle>>) =>
  report.results.map((result) => result.focus.value);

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
    const report = await validateTurtle(
      `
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
        SELECT DISTINCT ?path WHERE { $this ?path ?v FILTER(?path != $currentShape) }""" ] .`,
      { profile: "shacl-1.0" },
    );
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

  it("ties results to the focus when $this appears only in an expression", async () => {
    const report = await validateTurtle(`
      ex:S sh:targetNode ex:a , ex:b ; sh:sparql [ sh:select """
        SELECT ?value (STR($this) AS ?label) WHERE { $this <http://example.org/p> ?value . FILTER(?value = "bad") }""" ] .
      ex:a ex:p "bad" . ex:b ex:p "good" .`);
    expect(foci(report)).toEqual(["http://example.org/a"]);
  });

  it("leaves $this inside strings alone", async () => {
    const report = await validateTurtle(`
      ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this ?value WHERE { $this <http://example.org/p> ?value . FILTER(?value = "$this") }""" ] .
      ex:a ex:p "$this" .`);
    expect(report.results).toHaveLength(1);
  });

  it("binds $this inside a subquery that does not project it, under 1.2", async () => {
    const report = await validateTurtle(`
      ex:S sh:targetNode ex:a , ex:b ; sh:sparql [ sh:select """
        SELECT $this ?value WHERE { { SELECT ?value WHERE { $this <http://example.org/p> ?value } } FILTER(?value = "bad") }""" ] .
      ex:a ex:p "bad" . ex:b ex:p "good" .`);
    expect(foci(report)).toEqual(["http://example.org/a"]);
  });

  it("refuses a subquery that does not project $this, under 1.0", async () => {
    await expect(
      validateTurtle(
        `ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
          SELECT $this WHERE { { SELECT ?v WHERE { $this <http://example.org/p> ?v } } }""" ] .`,
        { profile: "shacl-1.0" },
      ),
    ).rejects.toThrow("has a subquery that does not project $this");
  });

  it("matches forbidden keywords as words, not inside IRIs or variable names", async () => {
    const service = await validateTurtle(`
      ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this WHERE { $this a <http://schema.org/Service> }""" ] .
      ex:a a <http://schema.org/Service> .`);
    expect(service.results).toHaveLength(1);
    const values = await validateTurtle(
      `ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this ?values WHERE { $this <http://example.org/p> ?values }""" ] .
      ex:a ex:p 1 .`,
      { profile: "shacl-1.0" },
    );
    expect(values.results).toHaveLength(1);
  });

  it("keeps the prefixes of each inlined constraint apart", async () => {
    const report = await validateTurtle(`
      ex:A sh:targetNode ex:a ; sh:node ex:B , ex:C ; sh:sparql [ sh:select """
        PREFIX p: <http://a.example/>
        SELECT $this WHERE { $this p:flag true }""" ] .
      ex:B sh:sparql [ sh:select """
        PREFIX p: <http://b.example/>
        SELECT $this WHERE { $this p:flag true }""" ] .
      ex:C sh:sparql [ sh:select """
        PREFIX p: <http://c.example/>
        SELECT $this WHERE { $this p:flag true }""" ] .
      ex:a <http://b.example/flag> true .`);
    expect(
      report.results.map((result) => result.component.split("#")[1]),
    ).toEqual(["NodeConstraintComponent"]);
  });

  it("resolves relative IRIs against the query's BASE", async () => {
    const report = await validateTurtle(`
      ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        BASE <http://example.org/>
        SELECT $this WHERE { $this <p> ?x }""" ] .
      ex:a ex:p 1 .`);
    expect(report.results).toHaveLength(1);
  });

  it("refuses binding $this with AS or VALUES", async () => {
    await expect(
      validateTurtle(`ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this WHERE { BIND(<http://example.org/z> AS $this) }""" ] .`),
    ).rejects.toThrow("binds the pre-bound variable $this");
    await expect(
      validateTurtle(`ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this WHERE { VALUES $this { <http://example.org/a> } }""" ] .`),
    ).rejects.toThrow("binds the pre-bound variable $this");
  });

  it("leaves $currentShape unbound under 1.2", async () => {
    const report = await validateTurtle(`
      ex:S sh:targetNode ex:a ; sh:sparql [ sh:select """
        SELECT $this WHERE { FILTER(BOUND($currentShape)) }""" ] .`);
    expect(report.results).toHaveLength(0);
  });

  it("refuses $currentShape on a blank shape under 1.0", async () => {
    await expect(
      validateTurtle(
        `[] sh:targetNode ex:a ; sh:sparql [ sh:select """
          SELECT $this WHERE { FILTER(!BOUND($currentShape)) $this <http://example.org/p> ?x }""" ] .
        ex:a ex:p 1 .`,
        { profile: "shacl-1.0" },
      ),
    ).rejects.toThrow("uses $currentShape");
  });
});
