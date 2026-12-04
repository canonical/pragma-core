import { describe, expect, it } from "vitest";
import validateTurtle from "../../testing/validateTurtle.js";

const values = (report: Awaited<ReturnType<typeof validateTurtle>>) =>
  report.results.map((result) => result.value?.value);

describe("valueTypeReaders", () => {
  describe("readClass", () => {
    it("accepts instances of subclasses and refuses literals and others", async () => {
      const report = await validateTurtle(`
        ex:Sub rdfs:subClassOf ex:C .
        ex:a ex:p ex:i1, ex:i2, "lit" . ex:i1 a ex:Sub . ex:i2 a ex:Other .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:class ex:C ] .`);
      expect(values(report).sort()).toEqual(["http://example.org/i2", "lit"]);
    });

    it("reads a list as a union of classes under SHACL 1.2", async () => {
      const report = await validateTurtle(`
        ex:a ex:p ex:i1, ex:i2, ex:i3 . ex:i1 a ex:A . ex:i2 a ex:B .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:class ( ex:A ex:B ) ] .`);
      expect(values(report)).toEqual(["http://example.org/i3"]);
    });

    it("fails every value for an empty list", async () => {
      const report = await validateTurtle(`
        ex:a a ex:A . ex:s sh:targetNode ex:a ; sh:class () .`);
      expect(values(report)).toEqual(["http://example.org/a"]);
    });

    it("refuses a list under SHACL 1.0", async () => {
      await expect(
        validateTurtle(`ex:s sh:targetNode ex:a ; sh:class ( ex:A ) .`, {
          profile: "shacl-1.0",
        }),
      ).rejects.toThrow("must be an IRI");
    });

    it("refuses a list with a literal member under SHACL 1.2", async () => {
      await expect(
        validateTurtle(`ex:s sh:targetNode ex:a ; sh:class ( "A" ) .`),
      ).rejects.toThrow("list of IRIs");
    });
  });

  describe("readDatatype", () => {
    it("checks the datatype and the lexical space of castable types", async () => {
      const report = await validateTurtle(`
        ex:a ex:p 1, "x"^^xsd:integer, "1", ex:i .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype xsd:integer ] .`);
      expect(values(report).sort()).toEqual(["1", "http://example.org/i", "x"]);
    });

    it("checks the range of integer types derived from xsd:integer", async () => {
      const report = await validateTurtle(`
        ex:a ex:byte "7"^^xsd:byte, "c"^^xsd:byte ;
          ex:positive "1"^^xsd:positiveInteger, "x"^^xsd:positiveInteger ;
          ex:negative "-1"^^xsd:negativeInteger, "1"^^xsd:negativeInteger .
        ex:s sh:targetNode ex:a ;
          sh:property [ sh:path ex:byte ; sh:datatype xsd:byte ] ;
          sh:property [ sh:path ex:positive ; sh:datatype xsd:positiveInteger ] ;
          sh:property [ sh:path ex:negative ; sh:datatype xsd:negativeInteger ] .`);
      expect(values(report).sort()).toEqual(["1", "c", "x"]);
    });

    it("flags an out-of-range literal of a derived integer type", async () => {
      const report = await validateTurtle(`
        ex:a ex:p "300"^^xsd:byte .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype xsd:byte ] .`);
      expect(report.conforms).toBe(false);
    });

    // Oxigraph stores a valid literal of a type derived from xsd:integer as
    // a plain xsd:integer, so the original datatype is gone before
    // validation starts. These cases are documented in the README.
    const REWRITE =
      "Oxigraph stores the literal as xsd:integer, so its original datatype is lost";

    it.fails(`does not accept an xsd:integer as an xsd:byte (expected to fail: ${REWRITE})`, async () => {
      const report = await validateTurtle(`
        ex:a ex:p "5"^^xsd:integer .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype xsd:byte ] .`);
      expect(report.conforms).toBe(false);
    });

    it.fails(`does not accept an xsd:integer as an xsd:nonNegativeInteger (expected to fail: ${REWRITE})`, async () => {
      const report = await validateTurtle(`
        ex:a ex:p 5 .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype xsd:nonNegativeInteger ] .`);
      expect(report.conforms).toBe(false);
    });

    it.fails(`does not accept an xsd:byte as an xsd:integer (expected to fail: ${REWRITE})`, async () => {
      const report = await validateTurtle(`
        ex:a ex:p "5"^^xsd:byte .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype xsd:integer ] .`);
      expect(report.conforms).toBe(false);
    });

    it("trusts the lexical form of other datatypes", async () => {
      const report = await validateTurtle(`
        ex:a ex:p "anything"^^ex:dt .
        ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:datatype ex:dt ] .`);
      expect(report.conforms).toBe(true);
    });

    it("reads a list of datatypes, and fails all values for an empty one", async () => {
      const report = await validateTurtle(`
        ex:a ex:p "a"@en, "b", 3 ; ex:q "c" .
        ex:s sh:targetNode ex:a ;
          sh:property [ sh:path ex:p ; sh:datatype ( xsd:string rdf:langString ) ] ;
          sh:property [ sh:path ex:q ; sh:datatype () ] .`);
      expect(values(report).sort()).toEqual(["3", "c"]);
    });
  });

  describe("readNodeKind", () => {
    it("checks each node kind", async () => {
      const report = await validateTurtle(`
        ex:a ex:iri ex:x, "l" ; ex:blank [], ex:x ; ex:literal "l", ex:x ;
          ex:bi ex:x, "l" ; ex:bl "l", ex:x ; ex:il "l", [] .
        ex:s sh:targetNode ex:a ;
          sh:property [ sh:path ex:iri ; sh:nodeKind sh:IRI ] ;
          sh:property [ sh:path ex:blank ; sh:nodeKind sh:BlankNode ] ;
          sh:property [ sh:path ex:literal ; sh:nodeKind sh:Literal ] ;
          sh:property [ sh:path ex:bi ; sh:nodeKind sh:BlankNodeOrIRI ] ;
          sh:property [ sh:path ex:bl ; sh:nodeKind sh:BlankNodeOrLiteral ] ;
          sh:property [ sh:path ex:il ; sh:nodeKind sh:IRIOrLiteral ] .`);
      expect(report.results).toHaveLength(6);
    });

    it("reads a list of node kinds, with triple terms under SHACL 1.2", async () => {
      const report = await validateTurtle(`
        ex:a ex:p ex:x, "l", <<( ex:a ex:b ex:c )>> ; ex:q ex:x .
        ex:s sh:targetNode ex:a ;
          sh:property [ sh:path ex:p ; sh:nodeKind ( sh:IRI sh:TripleTerm ) ] ;
          sh:property [ sh:path ex:q ; sh:nodeKind () ] .`);
      expect(values(report).sort()).toEqual(["http://example.org/x", "l"]);
    });

    it("refuses an unknown node kind", async () => {
      await expect(
        validateTurtle(
          `ex:s sh:targetNode ex:a ; sh:nodeKind sh:TripleTerm .`,
          {
            profile: "shacl-1.0",
          },
        ),
      ).rejects.toThrow("is not a node kind");
      await expect(
        validateTurtle(`ex:s sh:targetNode ex:a ; sh:nodeKind ex:Kind .`),
      ).rejects.toThrow("is not a node kind");
    });
  });
});
