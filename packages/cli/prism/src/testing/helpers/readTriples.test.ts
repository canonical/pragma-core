import { describe, expect, it } from "vitest";
import readTriples from "./readTriples.js";

describe("readTriples", () => {
  it("returns each triple as a sorted line, blank nodes collapsed", async () => {
    const triples = await readTriples(`
@prefix ex: <https://example.com/> .
ex:b ex:p "two"@en .
ex:a ex:p [ ex:q 1 ] .
`);
    expect(triples).toEqual([
      "<https://example.com/a> <https://example.com/p> _:",
      '<https://example.com/b> <https://example.com/p> "two"@en',
      '_: <https://example.com/q> "1"^^<http://www.w3.org/2001/XMLSchema#integer>',
    ]);
  });

  it("rejects a document the parser rejects", async () => {
    await expect(readTriples("ex:a ex:p ex:b .")).rejects.toThrow();
  });
});
