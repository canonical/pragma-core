import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import readPrefixDeclarations from "./readPrefixDeclarations.js";

describe("readPrefixDeclarations", () => {
  it("collects declarations through imports and version IRIs", async () => {
    const graph = await indexTurtle(`
      ex:shapes owl:imports ex:base-v1 ; sh:declare [ sh:prefix "a" ; sh:namespace "http://a/" ] .
      ex:base owl:versionIRI ex:base-v1 ; owl:imports ex:shapes ;
        sh:declare [ sh:prefix "b" ; sh:namespace "http://b/" ], [ sh:prefix "broken" ] .`);
    expect(
      readPrefixDeclarations(graph, [
        { termType: "NamedNode", value: "http://example.org/shapes" },
      ]).sort(),
    ).toEqual([
      ["a", "http://a/"],
      ["b", "http://b/"],
    ]);
  });
});
