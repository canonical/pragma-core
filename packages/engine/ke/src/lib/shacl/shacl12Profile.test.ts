import { describe, expect, it } from "vitest";
import validateTurtle from "../../testing/validateTurtle.js";

describe("shacl12Profile", () => {
  it("counts only disallowed severities against conformance", async () => {
    const report = await validateTurtle(
      `ex:s sh:targetNode ex:a ; sh:severity sh:Debug ; sh:in () .`,
    );
    expect(report).toMatchObject({ conforms: true, profile: "shacl-1.2" });
    expect(report.results).toHaveLength(1);
  });

  it("takes a conformance-disallow set and reports it when it is not the default", async () => {
    const shapes = `ex:s sh:targetNode ex:a ; sh:severity sh:Warning ; sh:in () .`;
    const custom = await validateTurtle(shapes, {
      conformanceDisallows: ["http://www.w3.org/ns/shacl#Violation"],
    });
    expect(custom).toMatchObject({
      conforms: true,
      conformanceDisallows: ["http://www.w3.org/ns/shacl#Violation"],
    });
    const same = await validateTurtle(shapes, {
      conformanceDisallows: [
        "http://www.w3.org/ns/shacl#Info",
        "http://www.w3.org/ns/shacl#Warning",
        "http://www.w3.org/ns/shacl#Violation",
      ],
    });
    expect(same.conformanceDisallows).toBeUndefined();
    const shorter = await validateTurtle(shapes, {
      conformanceDisallows: [
        "http://www.w3.org/ns/shacl#Warning",
        "http://www.w3.org/ns/shacl#Violation",
      ],
    });
    expect(shorter.conformanceDisallows).toHaveLength(2);
  });

  it("reads severity, messages and deactivation from reifiers", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode "x" ; sh:message "shape" ;
        sh:datatype xsd:integer {| sh:severity sh:Info ; sh:message "constraint" |} ;
        sh:minLength 5 ; sh:maxLength 0 {| sh:deactivated true |} .`);
    expect(
      report.results
        .map((result) => [
          result.severity.split("#")[1],
          result.messages[0]?.value,
        ])
        .sort(),
    ).toEqual([
      ["Info", "constraint"],
      ["Violation", "shape"],
    ]);
  });

  it("applies conditions, including superclasses that are shapes", async () => {
    const report = await validateTurtle(`
      ex:Parent a rdfs:Class, sh:NodeShape ; sh:class ex:Marked .
      ex:Child a rdfs:Class, sh:NodeShape ; rdfs:subClassOf ex:Parent, ex:Plain .
      ex:Parent rdfs:subClassOf ex:Child .
      ex:a ex:p 1 ; a ex:Marked . ex:b ex:p 1 .
      ex:s sh:targetNode ex:a, ex:b ; sh:condition ex:Child ; sh:maxCount 0 ; sh:property [ sh:path ex:p ; sh:maxCount 0 ] .`);
    expect(new Set(report.results.map((result) => result.focus.value))).toEqual(
      new Set(["http://example.org/a"]),
    );
  });

  it("uses constant sh:values and sh:defaultValue as value nodes", async () => {
    const report = await validateTurtle(`
      ex:a ex:p 1 . ex:b ex:q 1 .
      ex:s sh:targetNode ex:a, ex:b ;
        sh:property [ sh:path ex:p ; sh:values 2 ; sh:maxCount 1 ] ;
        sh:property [ sh:path ex:p ; sh:defaultValue 3 ; sh:in ( 1 ) ] .`);
    expect(
      report.results
        .map((result) => [result.focus.value, result.value?.value ?? "count"])
        .sort(),
    ).toEqual([
      ["http://example.org/a", "count"],
      ["http://example.org/b", "3"],
    ]);
  });

  it("refuses a non-constant node expression in sh:values or sh:defaultValue", async () => {
    for (const predicate of ["sh:values", "sh:defaultValue"]) {
      await expect(
        validateTurtle(`
          ex:a ex:p 1 .
          ex:s sh:targetNode ex:a ;
            sh:property [ sh:path ex:p ; ${predicate} [ sh:path ex:q ] ; sh:minCount 1 ] .`),
      ).rejects.toThrow(
        `has a non-constant node expression in ${predicate}, which is not supported`,
      );
    }
  });

  it("selects where targets and explicit sh:shape targets", async () => {
    const report = await validateTurtle(`
      ex:a a ex:C . ex:b sh:shape ex:s .
      ex:s sh:targetWhere [ sh:class ex:C ] ; sh:in () .`);
    expect(report.results.map((result) => result.focus.value).sort()).toEqual([
      "http://example.org/a",
      "http://example.org/b",
    ]);
  });

  it("reads prefix declarations of the shapes graph without sh:prefixes", async () => {
    const report = await validateTurtle(`
      ex:graph a sh:ShapesGraph ; sh:declare [ sh:prefix "my" ; sh:namespace "http://example.org/" ] .
      ex:a ex:p 1 .
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:select "SELECT $this WHERE { $this my:p 1 }" ] .`);
    expect(report.results).toHaveLength(1);
  });

  it("gives SPARQL results the constraint node's severity", async () => {
    const report = await validateTurtle(
      `ex:S sh:targetNode ex:a ; sh:sparql [ sh:severity sh:Warning ; sh:select """
        SELECT $this WHERE { $this <http://example.org/p> ?x }""" ] .
      ex:a ex:p 1 .`,
    );
    expect(report.results.map((result) => result.severity)).toEqual([
      "http://www.w3.org/ns/shacl#Warning",
    ]);
  });

  it("compares language tags with their base direction", async () => {
    const report = await validateTurtle(
      `ex:S sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:uniqueLang true ] .
      ex:a ex:p "x"@en--ltr , "y"@en--rtl .`,
    );
    expect(report.conforms).toBe(true);
  });
});
