import { describe, expect, it } from "vitest";
import {
  TURTLE_NEIGHBOURHOOD,
  TURTLE_NEIGHBOURHOOD_PREFIXES,
  TURTLE_NEIGHBOURHOOD_TRIPLES,
} from "../../testing/fixtures/turtleNeighbourhood.js";
import readTriples from "../../testing/helpers/readTriples.js";
import type { InspectResult } from "../runtime/readEntity.js";
import { toTurtle } from "./turtle.js";

const EX = "https://example.com/";

/** A one-triple neighbourhood of `subject`, compacted with `prefixes`. */
function buildOneTriple(
  subject: string,
  prefixes: Readonly<Record<string, string>>,
): InspectResult {
  return {
    uri: subject,
    groups: [
      {
        predicate: { termType: "NamedNode", value: `${EX}p` },
        objects: [{ termType: "Literal", value: "x" }],
      },
    ],
    nested: {},
    inbound: [],
    detail: "standard",
    prefixes,
    iris: {},
  };
}

describe("toTurtle", () => {
  it("writes names the Turtle parser reads back to the same triples", async () => {
    const turtle = toTurtle(
      TURTLE_NEIGHBOURHOOD,
      TURTLE_NEIGHBOURHOOD_PREFIXES,
    );
    expect(await readTriples(turtle)).toEqual(TURTLE_NEIGHBOURHOOD_TRIPLES);
  });

  it("escapes the local part of a prefixed name", () => {
    const turtle = toTurtle(
      TURTLE_NEIGHBOURHOOD,
      TURTLE_NEIGHBOURHOOD_PREFIXES,
    );
    expect(turtle).toContain("ex:menu\\/lunch\n");
  });

  it("writes an absolute IRI whose scheme is a prefix label as the IRI", () => {
    const turtle = toTurtle(
      TURTLE_NEIGHBOURHOOD,
      TURTLE_NEIGHBOURHOOD_PREFIXES,
    );
    expect(turtle).toContain('"5"^^<urn:unit:mm>');
    expect(turtle).not.toContain("@prefix urn:");
  });

  it.each([
    ["an empty prefix label", { "": EX }, "@prefix : <https://example.com/> ."],
    [
      "a non-ASCII prefix label",
      { é: EX },
      "@prefix é: <https://example.com/> .",
    ],
  ])("declares %s it writes", async (_, prefixes, declaration) => {
    const turtle = toTurtle(buildOneTriple(`${EX}s`, prefixes), prefixes);
    expect(turtle).toContain(declaration);
    expect(await readTriples(turtle)).toEqual([`<${EX}s> <${EX}p> "x"`]);
  });

  it("writes the IRI for a prefix label Turtle does not accept", async () => {
    const prefixes = { "c++": EX };
    const turtle = toTurtle(buildOneTriple(`${EX}s`, prefixes), prefixes);
    expect(turtle).not.toContain("@prefix");
    expect(await readTriples(turtle)).toEqual([`<${EX}s> <${EX}p> "x"`]);
  });
});
