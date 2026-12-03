import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

describe("cardinalityReaders", () => {
  it("readMinCount and readMaxCount count distinct value nodes", async () => {
    const report = await validateTurtle(`
      ex:none ex:q 1 . ex:two ex:p 1, 2 . ex:three ex:p 1, 2, 3 .
      ex:s sh:targetNode ex:none, ex:two, ex:three ;
        sh:property [ sh:path ex:p ; sh:minCount 1 ; sh:maxCount 2 ] .`);
    expect(
      report.results
        .map((result) => [result.focus.value, result.component])
        .sort(),
    ).toEqual([
      [
        "http://example.org/none",
        "http://www.w3.org/ns/shacl#MinCountConstraintComponent",
      ],
      [
        "http://example.org/three",
        "http://www.w3.org/ns/shacl#MaxCountConstraintComponent",
      ],
    ]);
  });

  it("readQualifiedValueShape counts conforming values, apart from siblings when disjoint", async () => {
    const report = await validateTurtle(`
      ex:a ex:p ex:x, ex:y . ex:x a ex:A, ex:B . ex:y a ex:A .
      ex:s sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:qualifiedValueShape [ sh:class ex:A ] ;
          sh:qualifiedValueShapesDisjoint true ; sh:qualifiedMinCount 2 ; sh:qualifiedMaxCount 0 ] ;
        sh:property [ sh:path ex:p ; sh:qualifiedValueShape [ sh:class ex:B ] ;
          sh:qualifiedValueShapesDisjoint true ; sh:qualifiedMaxCount 0 ] .`);
    expect(
      report.results.map((result) => result.component.split("#")[1]).sort(),
    ).toEqual([
      "QualifiedMaxCountConstraintComponent",
      "QualifiedMinCountConstraintComponent",
    ]);
  });

  it("ignores a shape without sh:qualifiedValueShape", async () => {
    const report = await validateTurtle(`
      ex:s sh:targetNode ex:a ; sh:property [ sh:path ex:p ; sh:qualifiedMinCount 1 ] .`);
    expect(report.conforms).toBe(true);
  });
});
