import { describe, expect, it } from "vitest";
import tokenizeSparql from "./tokenizeSparql.js";

/** The significant tokens of a query, as `kind:text`. */
const significant = (query: string) =>
  tokenizeSparql(query)
    .filter((token) => token.kind !== "space")
    .map((token) => `${token.kind}:${token.text}`);

describe("tokenizeSparql", () => {
  it("gives the query back when its tokens are joined", () => {
    const query = `PREFIX ex: <http://example.org/> # a comment
      SELECT $this ?value WHERE { $this ex:p ?value . FILTER(?value != "x") }`;
    expect(
      tokenizeSparql(query)
        .map((token) => token.text)
        .join(""),
    ).toBe(query);
  });

  it("keeps strings, IRIs and comments whole", () => {
    expect(
      significant(
        `"$this" '$this' """a "quoted" $this""" '''b''' <http://schema.org/Service> # $this VALUES`,
      ),
    ).toEqual([
      'string:"$this"',
      "string:'$this'",
      'string:"""a "quoted" $this"""',
      "string:'''b'''",
      "iri:<http://schema.org/Service>",
      "comment:# $this VALUES",
    ]);
  });

  it("tells variables, prefixed names, blank nodes, words and numbers apart", () => {
    expect(
      significant(
        String.raw`?values $this ex:a\-b :local ex: _:b1 VALUES a 1.5e3 "x"@en-GB--ltr ^^`,
      ),
    ).toEqual([
      "variable:?values",
      "variable:$this",
      String.raw`pname:ex:a\-b`,
      "pname::local",
      "pname:ex:",
      "blank:_:b1",
      "word:VALUES",
      "word:a",
      "number:1.5e3",
      'string:"x"',
      "lang:@en-GB--ltr",
      "punct:^^",
    ]);
  });

  it("reads a lone angle bracket as an operator", () => {
    expect(significant("?a < ?b && ?c <= 2")).toEqual([
      "variable:?a",
      "punct:<",
      "variable:?b",
      "punct:&&",
      "variable:?c",
      "punct:<=",
      "number:2",
    ]);
  });
});
