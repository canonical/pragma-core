import { describe, expect, it } from "vitest";
import loadEngine from "../../node/loadEngine.js";
import { SHACL_PREFIXES } from "../../testing/fixtures.js";
import validateTurtle from "../../testing/validateTurtle.js";
import createStore from "../createStore.js";

/** Validates data against shapes loaded apart from it. */
async function validateApart(data: string, shapes: string) {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: `${SHACL_PREFIXES}\n${data}` }],
  });
  return store.validate({
    shapes: [{ content: `${SHACL_PREFIXES}\n${shapes}` }],
  });
}

describe("gatherReport", () => {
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
        sourceShapeId: "http://example.org/sp",
        messages: [
          { termType: "Literal", value: "integers only", language: "en" },
        ],
      },
    ]);
  });

  it("orders results that differ only in their shape the same on every load", async () => {
    const ttl = (first: string, second: string) => `
      ex:a ex:p 1 .
      ex:s sh:targetNode ex:a ; sh:property ${first}, ${second} .`;
    const x = '[ sh:path ex:p ; sh:maxCount 0 ; sh:message "x" ]';
    const y = '[ sh:path ex:p ; sh:maxCount 0 ; sh:message "y" ]';
    const orders = new Set<string>();
    for (let load = 0; load < 6; load++) {
      const report = await validateTurtle(load % 2 ? ttl(x, y) : ttl(y, x));
      orders.add(report.results.map((r) => r.sourceShapeId).join(" "));
    }
    expect(orders.size).toBe(1);
  });

  it("removes a message placeholder that has no value", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode ex:a ; sh:sparql [ sh:message "x{?missing}y" ; sh:select "SELECT $this WHERE {}" ] .`);
    expect(report.results[0]?.messages[0]?.value).toBe("xy");
  });

  it("fills the placeholders of a core constraint's message", async () => {
    const report = await validateTurtle(`
      ex:a ex:p "x", "y" .
      ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:maxCount 1 ;
        sh:message "{$this} has more than {$maxCount} {$path}{?nothing}" ] ;
        sh:property [ sh:path ex:p ; sh:datatype xsd:integer ; sh:message "{$value} is not {$datatype}" ] .
      ex:t sh:targetNode ex:a ; sh:class ex:C ; sh:message "{$path}{$value}" .`);
    expect(report.results.map((r) => r.messages[0]?.value).sort()).toEqual([
      "http://example.org/a",
      "http://example.org/a has more than 1 <http://example.org/p>",
      "x is not http://www.w3.org/2001/XMLSchema#integer",
      "y is not http://www.w3.org/2001/XMLSchema#integer",
    ]);
  });

  it("gives a blank-node shape the same identity on every load, whatever the triple order", async () => {
    const shapes = (order: string[]) => `
      ex:a ex:p 1 .
      ex:s sh:targetNode ex:a ;
        ${order.join(" ;\n        ")} .`;
    const first = await validateTurtle(
      shapes([
        "sh:property [ sh:path ex:p ; sh:datatype xsd:string ; sh:maxCount 3 ]",
        "sh:property [ sh:path ex:q ; sh:minCount 1 ]",
      ]),
    );
    const second = await validateTurtle(
      shapes([
        "sh:property [ sh:path ex:q ; sh:minCount 1 ]",
        "sh:property [ sh:maxCount 3 ; sh:datatype xsd:string ; sh:path ex:p ]",
      ]),
    );
    const ids = (report: typeof first) =>
      report.results.map((r) => r.sourceShapeId).sort();
    expect(ids(first)).toEqual(ids(second));
    expect(ids(first)).toHaveLength(2);
    for (const id of ids(first))
      expect(id).toMatch(/^urn:ke:shape:[0-9a-f]{32}$/);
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

  it("reaches a node absent from the data through nested zero-length steps", async () => {
    const report = await validateApart(
      "ex:x ex:r ex:y .",
      `ex:s sh:targetNode ex:absent , "lit" ;
        sh:property [ sh:path [ sh:alternativePath ( [ sh:zeroOrMorePath ex:p ] ex:q ) ] ; sh:minCount 1 ] ;
        sh:property [ sh:path [ sh:inversePath [ sh:zeroOrOnePath ex:p ] ] ; sh:minCount 1 ] ;
        sh:property [ sh:path ( [ sh:zeroOrOnePath ex:p ] [ sh:zeroOrMorePath ex:q ] ) ; sh:minCount 1 ] ;
        sh:property [ sh:path [ sh:oneOrMorePath [ sh:zeroOrOnePath ex:p ] ] ; sh:minCount 1 ] ;
        sh:property [ sh:path ( ex:p [ sh:zeroOrOnePath ex:q ] ) ; sh:maxCount 0 ] .`,
    );
    expect(report.results).toEqual([]);
  });

  it("fails when a SPARQL constraint inside a referenced shape reports a failure", async () => {
    await expect(
      validateTurtle(`
        ex:s sh:targetNode ex:a ; sh:node ex:n .
        ex:n sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .`),
    ).rejects.toThrow("reported a failure");
    const report = await validateTurtle(`
      ex:s sh:targetNode ex:a ; sh:node ex:n .
      ex:n sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(false AS ?failure) }" ] .`);
    expect(report.conforms).toBe(false);
  });

  it("reports the disallowed severities the run was started with", async () => {
    const store = await createStore({
      engine: await loadEngine(),
      sources: [
        {
          content: `${SHACL_PREFIXES}
            ex:s sh:targetNode ex:a ; sh:severity sh:Warning ; sh:nodeKind sh:Literal .`,
        },
      ],
    });
    const violation = "http://www.w3.org/ns/shacl#Violation";
    const conformanceDisallows = [violation];
    const pending = store.validate({ conformanceDisallows });
    conformanceDisallows.push("http://www.w3.org/ns/shacl#Warning");
    expect(await pending).toMatchObject({
      conforms: true,
      conformanceDisallows: [violation],
    });
  });

  it("orders results by focus node, path, component and value", async () => {
    const report = await validateTurtle(`
      ex:b ex:p 2, 1 . ex:a ex:q "x" .
      ex:s sh:targetNode ex:b, ex:a ;
        sh:property [ sh:path ex:q ; sh:minCount 1 ; sh:datatype xsd:integer ] ;
        sh:property [ sh:path ex:p ; sh:datatype xsd:string ; sh:maxCount 1 ] .`);
    expect(
      report.results.map((result) => [
        result.focus.value.slice(-1),
        result.path?.kind === "predicate" ? result.path.iri.slice(-1) : "",
        result.component.split("#")[1],
        result.value?.value ?? "",
      ]),
    ).toEqual([
      ["a", "q", "DatatypeConstraintComponent", "x"],
      ["b", "p", "DatatypeConstraintComponent", "1"],
      ["b", "p", "DatatypeConstraintComponent", "2"],
      ["b", "p", "MaxCountConstraintComponent", ""],
      ["b", "q", "MinCountConstraintComponent", ""],
    ]);
  });
});
