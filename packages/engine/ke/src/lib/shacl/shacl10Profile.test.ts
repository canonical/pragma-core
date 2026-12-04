import { describe, expect, it } from "vitest";
import validateTurtle from "../../testing/validateTurtle.js";

const options = { profile: "shacl-1.0" as const };

describe("shacl10Profile", () => {
  it("counts every result against conformance", async () => {
    const report = await validateTurtle(
      `ex:s sh:targetNode ex:a ; sh:severity sh:Info ; sh:in () .`,
      options,
    );
    expect(report).toMatchObject({ conforms: false, profile: "shacl-1.0" });
  });

  it("targets the instances of a property shape that is also a class", async () => {
    const report = await validateTurtle(
      `ex:P a rdfs:Class, sh:PropertyShape ; sh:path ex:p ; sh:minCount 1 . ex:x a ex:P .`,
      options,
    );
    expect(report.results.map((result) => result.focus.value)).toEqual([
      "http://example.org/x",
    ]);
  });

  it("has no conformance-disallow set", async () => {
    await expect(
      validateTurtle("", { ...options, conformanceDisallows: [] }),
    ).rejects.toThrow("no conformance-disallow set");
  });

  it("ignores SHACL 1.2 features", async () => {
    const report = await validateTurtle(
      `ex:a a ex:C .
       ex:s sh:targetNode ex:a ; sh:condition [ sh:class ex:D ] ; sh:class ex:D ;
         sh:minCount 1 {| sh:deactivated true |} .
       ex:Shape a sh:ShapeClass ; sh:in () . ex:b a ex:Shape .
       ex:t sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:values 1 ; sh:maxCount 0 ] .`,
      options,
    );
    expect(
      report.results.map((result) => result.component.split("#")[1]),
    ).toEqual(["ClassConstraintComponent"]);
  });

  it("declares no default prefixes for SPARQL constraints", async () => {
    const report = await validateTurtle(
      `ex:graph a sh:ShapesGraph ; sh:declare [ sh:prefix "my" ; sh:namespace "http://example.org/" ] .
       ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this WHERE { FILTER(isIRI($this)) }" ] .`,
      options,
    );
    expect(report.results).toHaveLength(1);
  });

  it("refuses VALUES in a SPARQL constraint", async () => {
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this WHERE { VALUES ?x { 1 } }" ] .`,
        options,
      ),
    ).rejects.toThrow("VALUES");
  });

  it("gives SPARQL results the shape's severity, not the constraint node's", async () => {
    const report = await validateTurtle(
      `ex:S sh:targetNode ex:a ; sh:sparql [ sh:severity sh:Warning ; sh:select """
        SELECT $this WHERE { $this <http://example.org/p> ?x }""" ] .
      ex:a ex:p 1 .`,
      options,
    );
    expect(report.results.map((result) => result.severity)).toEqual([
      "http://www.w3.org/ns/shacl#Violation",
    ]);
  });

  it("refuses $shapesGraph in a SPARQL constraint", async () => {
    await expect(
      validateTurtle(
        `ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this WHERE { GRAPH $shapesGraph { } }" ] .`,
        options,
      ),
    ).rejects.toThrow("uses $shapesGraph");
  });

  it("compares language tags without base direction", async () => {
    const report = await validateTurtle(
      `ex:S sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:uniqueLang true ] .
      ex:a ex:p "x"@en--ltr , "y"@en--rtl .`,
      options,
    );
    expect(report.conforms).toBe(false);
  });
});
