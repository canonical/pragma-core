import { describe, expect, it } from "vitest";
import readTriples from "../../testing/helpers/readTriples.js";
import type { InspectResult } from "../runtime/readEntity.js";
import { toTurtle } from "./turtle.js";

const EX = "https://example.com/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const PREFIXES = { ex: EX };

/** A neighbourhood whose names all need escaping or a fallback in Turtle. */
const RESULT: InspectResult = {
  uri: `${EX}product/anbox`,
  prefixed: "ex:product/anbox",
  groups: [
    {
      predicate: { termType: "NamedNode", value: RDF_TYPE },
      objects: [{ termType: "NamedNode", value: `${EX}Product` }],
    },
    {
      predicate: { termType: "NamedNode", value: `${EX}has/part` },
      objects: [
        { termType: "NamedNode", value: `${EX}part#1` },
        { termType: "NamedNode", value: `${EX}v1.` },
        { termType: "BlankNode", value: "b0" },
      ],
    },
    {
      predicate: { termType: "NamedNode", value: `${EX}size` },
      objects: [
        { termType: "Literal", value: "4", datatype: "ex:unit/cm" },
        { termType: "Literal", value: "5", datatype: "urn:unit:mm" },
      ],
    },
  ],
  nested: {
    "ex:has/part": [
      {
        type: { termType: "NamedNode", value: `${EX}Part` },
        "ex:made/of": { termType: "NamedNode", value: `${EX}a×b` },
      },
    ],
  },
  inbound: [
    {
      predicate: { termType: "NamedNode", value: `${EX}uses/product` },
      count: 1,
      subjects: [{ termType: "NamedNode", value: `${EX}1st/app` }],
      exhibits: 1,
    },
  ],
  detail: "standard",
  prefixes: PREFIXES,
};

describe("toTurtle", () => {
  it("writes names the Turtle parser reads back to the same triples", async () => {
    const product = `<${EX}product/anbox>`;
    expect(await readTriples(toTurtle(RESULT, PREFIXES))).toEqual(
      [
        `${product} <${RDF_TYPE}> <${EX}Product>`,
        `${product} <${EX}has/part> <${EX}part#1>`,
        `${product} <${EX}has/part> <${EX}v1.>`,
        `${product} <${EX}has/part> _:`,
        `${product} <${EX}size> "4"^^<${EX}unit/cm>`,
        `${product} <${EX}size> "5"^^<urn:unit:mm>`,
        `_: <${RDF_TYPE}> <${EX}Part>`,
        `_: <${EX}made/of> <${EX}a×b>`,
        `<${EX}1st/app> <${EX}uses/product> ${product}`,
      ].sort(),
    );
  });

  it("escapes the local part of a prefixed name", () => {
    expect(toTurtle(RESULT, PREFIXES)).toContain("ex:product\\/anbox\n");
  });
});
