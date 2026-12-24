import { createStore } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { describe, expect, it } from "vitest";
import readShapeDescription from "./readShapeDescription.js";

const EX = "http://example.org/";
const SH = "http://www.w3.org/ns/shacl#";

/** Read the rows the compiler takes from a Turtle graph's shapes. */
const rowsOf = async (ttl: string) => {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [
      {
        content: `@prefix ex: <${EX}> . @prefix sh: <http://www.w3.org/ns/shacl#> .
          @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
          @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n${ttl}`,
      },
    ],
  });
  return readShapeDescription(await store.describeShapes());
};

describe("readShapeDescription", () => {
  it("reads one row per plain property shape on a class target, with its facts and hints", async () => {
    const { constraints, groups } = await rowsOf(`
      ex:S sh:targetClass ex:C ;
        sh:property [ sh:path ex:p ; sh:minCount 1 ; sh:maxCount 2 ; sh:datatype xsd:string ;
          sh:nodeKind sh:Literal ; sh:pattern "^a" ; sh:minLength 1 ; sh:maxLength 9 ;
          sh:uniqueLang true ; sh:in ( "a" [] ) ; sh:class ex:K ;
          sh:name "P"@en, ex:notText ; sh:description "About p" ; sh:order 3 ;
          sh:group ex:g ; sh:defaultValue "a" ] ;
        sh:property [ sh:path ex:q ; sh:uniqueLang false ; sh:group [] ] .
      ex:g a sh:PropertyGroup .`);
    expect(constraints).toEqual([
      {
        targetClass: `${EX}C`,
        property: `${EX}p`,
        shape: expect.stringMatching(/^urn:ke:shape:/),
        severity: `${SH}Violation`,
        minCount: 1,
        maxCount: 2,
        datatype: "http://www.w3.org/2001/XMLSchema#string",
        classes: [`${EX}K`],
        nodeKind: "http://www.w3.org/ns/shacl#Literal",
        inValues: ["a"],
        pattern: "^a",
        minLength: 1,
        maxLength: 9,
        uniqueLang: true,
        names: [["P", "en"]],
        descriptions: [["About p", ""]],
        order: 3,
        group: `${EX}g`,
        defaultValue: "a",
      },
      {
        targetClass: `${EX}C`,
        property: `${EX}q`,
        shape: expect.stringMatching(/^urn:ke:shape:/),
        severity: `${SH}Violation`,
        // A blank group is known by a digest of what it says.
        group: expect.stringMatching(/^urn:ke:group:[0-9a-f]{32}$/),
      },
    ]);
    // An unordered group comes without an order; a blank one comes too.
    expect(groups).toEqual([
      { uri: `${EX}g`, labels: [] },
      { uri: expect.stringMatching(/^urn:ke:group:/), labels: [] },
    ]);
  });

  it("leaves out what decides nothing: deactivated, conditional, complex-path and warning shapes", async () => {
    const { constraints } = await rowsOf(`
      ex:Off sh:targetClass ex:C ; sh:deactivated true ; sh:property [ sh:path ex:a ; sh:minCount 1 ] .
      ex:S sh:targetClass ex:C ; sh:targetNode ex:n ;
        sh:property [ sh:path ex:b ; sh:minCount 1 ; sh:deactivated true ] ;
        sh:property [ sh:path [ sh:inversePath ex:c ] ; sh:minCount 1 ] ;
        sh:property [ sh:path ex:d ; sh:minCount 1 ; sh:severity sh:Warning ] ;
        sh:or ( ex:B1 ex:B2 ) ;
        sh:xone ( ex:B1 ) .
      ex:B1 sh:property [ sh:path ex:e ; sh:maxCount 1 ] .
      ex:B2 sh:deactivated true ; sh:property [ sh:path ex:f ; sh:maxCount 1 ] .
      ex:W sh:targetClass ex:C ; sh:or ( ex:B3 ) {| sh:severity sh:Warning |} .
      ex:B3 sh:property [ sh:path ex:g ; sh:maxCount 1 ] .`);
    expect(constraints).toEqual([
      // A warning's minimum is not a fact; its row stays for its hints.
      expect.objectContaining({
        targetClass: `${EX}C`,
        property: `${EX}d`,
        severity: `${SH}Warning`,
      }),
      expect.objectContaining({
        targetClass: `${EX}C`,
        property: `${EX}e`,
        fromOr: true,
        maxCount: 1,
      }),
    ]);
  });

  it("reads a shape that targets its class twice once", async () => {
    const { constraints } = await rowsOf(`
      ex:C a rdfs:Class, sh:NodeShape ; sh:targetClass ex:C ;
        sh:property [ sh:path ex:p ; sh:maxCount 1 ] .`);
    expect(constraints).toEqual([
      expect.objectContaining({
        targetClass: `${EX}C`,
        property: `${EX}p`,
        maxCount: 1,
      }),
    ]);
    expect(constraints[0]).not.toHaveProperty("minCount");
  });
});
