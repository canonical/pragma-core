/**
 * An entity neighbourhood, as the entity read projects it, whose every name
 * needs an escape or a fallback in Turtle: local parts with `/`, `#` and a
 * trailing `.`, a character no escape can write, a leading digit, and two
 * datatypes that compact to the same name: an absolute IRI whose scheme is
 * also a prefix label, and the IRI that prefix expands to. The Turtle writer's round-trip test reads it back to
 * {@link TURTLE_NEIGHBOURHOOD_TRIPLES}.
 */

import type { InspectResult } from "../../kernel/runtime/readEntity.js";

const EX = "https://example.com/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

/** The prefix map the neighbourhood was compacted with. */
export const TURTLE_NEIGHBOURHOOD_PREFIXES = {
  ex: EX,
  urn: `${EX}urn-namespace/`,
};

/** The neighbourhood of `ex:menu/lunch`. */
export const TURTLE_NEIGHBOURHOOD: InspectResult = {
  uri: `${EX}menu/lunch`,
  prefixed: "ex:menu/lunch",
  groups: [
    {
      predicate: { termType: "NamedNode", value: RDF_TYPE },
      objects: [{ termType: "NamedNode", value: `${EX}Menu` }],
    },
    {
      predicate: { termType: "NamedNode", value: `${EX}has/dish` },
      objects: [
        { termType: "NamedNode", value: `${EX}dish#1` },
        { termType: "NamedNode", value: `${EX}v1.` },
        { termType: "BlankNode", value: "b0" },
      ],
    },
    {
      predicate: { termType: "NamedNode", value: `${EX}size` },
      objects: [
        {
          termType: "Literal",
          value: "4",
          datatype: "ex:unit/cm",
          datatypeIri: `${EX}unit/cm`,
        },
        {
          termType: "Literal",
          value: "5",
          datatype: "urn:isbn:1",
          datatypeIri: "urn:isbn:1",
        },
        {
          termType: "Literal",
          value: "6",
          datatype: "urn:isbn:1",
          datatypeIri: `${EX}urn-namespace/isbn:1`,
        },
      ],
    },
  ],
  nested: {
    [`${EX}has/dish`]: [
      {
        type: { termType: "NamedNode", value: `${EX}Dish` },
        [`${EX}made/of`]: { termType: "NamedNode", value: `${EX}a×b` },
      },
    ],
  },
  inbound: [
    {
      predicate: { termType: "NamedNode", value: `${EX}serves/menu` },
      count: 1,
      subjects: [{ termType: "NamedNode", value: `${EX}1st/cafe` }],
      exhibits: 1,
    },
  ],
  detail: "standard",
  prefixes: TURTLE_NEIGHBOURHOOD_PREFIXES,
};

/** The triples {@link TURTLE_NEIGHBOURHOOD} asserts, as sorted N-Triples-like lines. */
export const TURTLE_NEIGHBOURHOOD_TRIPLES = [
  `<${EX}menu/lunch> <${RDF_TYPE}> <${EX}Menu>`,
  `<${EX}menu/lunch> <${EX}has/dish> <${EX}dish#1>`,
  `<${EX}menu/lunch> <${EX}has/dish> <${EX}v1.>`,
  `<${EX}menu/lunch> <${EX}has/dish> _:`,
  `<${EX}menu/lunch> <${EX}size> "4"^^<${EX}unit/cm>`,
  `<${EX}menu/lunch> <${EX}size> "5"^^<urn:isbn:1>`,
  `<${EX}menu/lunch> <${EX}size> "6"^^<${EX}urn-namespace/isbn:1>`,
  `_: <${RDF_TYPE}> <${EX}Dish>`,
  `_: <${EX}made/of> <${EX}a×b>`,
  `<${EX}1st/cafe> <${EX}serves/menu> <${EX}menu/lunch>`,
].sort();
