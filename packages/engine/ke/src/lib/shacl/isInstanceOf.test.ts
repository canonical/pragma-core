import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import isInstanceOf from "./isInstanceOf.js";

const ex = (name: string) => ({
  termType: "NamedNode" as const,
  value: `http://example.org/${name}`,
});

describe("isInstanceOf", () => {
  it("follows types and their superclasses, through cycles", async () => {
    const graph = await indexTurtle(`
      ex:a a ex:Sub . ex:Sub rdfs:subClassOf ex:Mid . ex:Mid rdfs:subClassOf ex:Top, ex:Sub .`);
    expect(isInstanceOf(graph, ex("a"), "http://example.org/Top")).toBe(true);
    expect(isInstanceOf(graph, ex("a"), "http://example.org/Other")).toBe(
      false,
    );
    expect(isInstanceOf(graph, ex("b"), "http://example.org/Top")).toBe(false);
  });
});
