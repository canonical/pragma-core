import { describe, expect, it } from "vitest";
import validateTurtle from "../../../testing/validateTurtle.js";

const components = (report: Awaited<ReturnType<typeof validateTurtle>>) =>
  report.results.map((result) => result.component.split("#")[1]).sort();

describe("shapeReaders", () => {
  it("readNode and readNot judge value nodes by conformance", async () => {
    const report = await validateTurtle(`
      ex:a ex:p ex:x, ex:y . ex:x a ex:C .
      ex:s sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:node [ sh:class ex:C ] ] ;
        sh:property [ sh:path ex:p ; sh:not [ sh:class ex:C ] ] .`);
    expect(components(report)).toEqual([
      "NodeConstraintComponent",
      "NotConstraintComponent",
    ]);
  });

  it("readAnd, readOr and readXone combine shapes, including empty lists", async () => {
    const report = await validateTurtle(`
      ex:a a ex:A, ex:B .
      ex:and sh:targetNode ex:a ; sh:and ( [ sh:class ex:A ] [ sh:class ex:C ] ) .
      ex:or sh:targetNode ex:a ; sh:or ( [ sh:class ex:C ] [ sh:class ex:D ] ) .
      ex:xone sh:targetNode ex:a ; sh:xone ( [ sh:class ex:A ] [ sh:class ex:B ] ) .
      ex:emptyAnd sh:targetNode ex:a ; sh:and () .
      ex:emptyOr sh:targetNode ex:a ; sh:or () .
      ex:emptyXone sh:targetNode ex:a ; sh:xone () .`);
    expect(components(report)).toEqual([
      "AndConstraintComponent",
      "OrConstraintComponent",
      "OrConstraintComponent",
      "XoneConstraintComponent",
      "XoneConstraintComponent",
    ]);
  });

  it("refuses a logical parameter that is not a list", async () => {
    await expect(
      validateTurtle(`ex:s sh:targetNode ex:a ; sh:or ex:x .`),
    ).rejects.toThrow("sh:or needs a list");
  });

  it("readSomeValue needs one conforming value node", async () => {
    const report = await validateTurtle(`
      ex:a ex:p ex:x . ex:b ex:p ex:y . ex:y a ex:C .
      ex:s sh:targetNode ex:a, ex:b ; sh:property [ sh:path ex:p ; sh:someValue [ sh:class ex:C ] ] .`);
    expect(report.results.map((result) => result.focus.value)).toEqual([
      "http://example.org/a",
    ]);
  });

  it("readReifierShape checks every reifier, and requires one when asked", async () => {
    const report = await validateTurtle(`
      ex:a ex:p 1 {| ex:source ex:doc |}, 2 {| ex:note "none" |}, 3 .
      ex:s sh:targetNode ex:a ;
        sh:property [ sh:path ex:p ; sh:reifierShape [ sh:property [ sh:path ex:source ; sh:minCount 1 ] ] ;
          sh:reificationRequired true ] .`);
    expect(report.results.map((result) => result.value?.value).sort()).toEqual([
      "2",
      "3",
    ]);
  });

  it("refuses sh:reifierShape on a path that is not an IRI", async () => {
    await expect(
      validateTurtle(`
        ex:s sh:targetNode ex:a ;
          sh:property [ sh:path [ sh:inversePath ex:p ] ; sh:reifierShape [ sh:class ex:C ] ] .`),
    ).rejects.toThrow("whose path is an IRI");
  });
});
