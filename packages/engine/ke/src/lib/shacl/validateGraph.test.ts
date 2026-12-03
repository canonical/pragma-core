import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

describe("validateGraph", () => {
  it("returns a conforming report for a graph without shapes", async () => {
    expect(await validateTurtle("ex:a ex:p 1 .")).toEqual({
      conforms: true,
      results: [],
      profile: "shacl-1.2",
    });
  });

  it("reports focus, path, value, component, severity, shape and messages", async () => {
    const report = await validateTurtle(`
      ex:a ex:p "x" .
      ex:s sh:targetNode ex:a ; sh:property ex:sp .
      ex:sp sh:path ex:p ; sh:datatype xsd:integer ; sh:message "integers only"@en .`);
    expect(report.results).toEqual([
      {
        focus: { termType: "NamedNode", value: "http://example.org/a" },
        path: { kind: "predicate", iri: "http://example.org/p" },
        value: { termType: "Literal", value: "x" },
        component: "http://www.w3.org/ns/shacl#DatatypeConstraintComponent",
        severity: "http://www.w3.org/ns/shacl#Violation",
        sourceShape: { termType: "NamedNode", value: "http://example.org/sp" },
        messages: [
          { termType: "Literal", value: "integers only", language: "en" },
        ],
      },
    ]);
  });

  it("leaves unknown message placeholders as they are", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:message "{?missing}" ; sh:select "SELECT $this WHERE {}" ] .`);
    expect(report.results[0]?.messages[0]?.value).toBe("{?missing}");
  });

  it("validates a node once per route that reaches it", async () => {
    const report = await validateTurtle(`
      ex:a ex:p ex:b . ex:c ex:p ex:b .
      ex:s1 sh:targetNode ex:a, ex:c ; sh:property ex:shared .
      ex:s2 sh:targetNode ex:a ; sh:property ex:shared .
      ex:shared sh:path ex:p ; sh:class ex:C .`);
    expect(report.results).toHaveLength(3);
  });

  it("validates value nodes reached through zero-length paths from literals", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode "lit" ; sh:property [ sh:path [ sh:zeroOrMorePath ex:p ] ; sh:nodeKind sh:IRI ] ;
        sh:property [ sh:path [ sh:zeroOrOnePath ex:p ] ; sh:nodeKind sh:IRI ] .`);
    expect(report.results.map((result) => result.value?.value)).toEqual([
      "lit",
      "lit",
    ]);
  });
});
