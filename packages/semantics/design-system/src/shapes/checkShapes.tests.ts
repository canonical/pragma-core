import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkShapes,
  formatFindings,
  packageShapes,
  packageSources,
} from "./checkShapes.js";

const ROOT = join(import.meta.dirname, "..", "..");
const ONTOLOGY = join(ROOT, "definitions", "ontology.ttl");

const PREFIXES = `
@prefix ds: <https://ds.canonical.com/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;

/** A component, valid but for what the test adds or leaves out. */
const component = (body: string) => ({
  content: `${PREFIXES}
ds:global a ds:Tier ; ds:name "Global" .
ds:global.component.example a ds:Component ; ds:name "Example" ; ${body} .`,
});

describe("checkShapes, over the committed graph", () => {
  it("finds no violation, and prints what is not met yet", async () => {
    const { violations, warnings } = await checkShapes(
      packageSources(ROOT),
      packageShapes(ROOT),
    );
    // Warnings are requirements the data does not meet yet. They are fixed at the
    // source, not here, so they are printed for the reader of the run and never
    // fail it. A violation is a requirement the data breaks: a sync that breaks one
    // fails this test, and the fix is made in the source document. Written to
    // stderr directly: the runner hides console output from a passing test.
    if (warnings.length > 0) {
      process.stderr.write(
        `${warnings.length} shape warning(s), not enforced:\n${formatFindings(warnings, 10)}\n`,
      );
    }
    expect(formatFindings(violations)).toBe("");
  });
});

describe("checkShapes, over a broken graph", () => {
  it("reports a block with no tier as a violation", async () => {
    const { violations } = await checkShapes(
      [ONTOLOGY, component(`ds:summary "An example."`)],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([
      {
        thing: "ds:global.component.example",
        message:
          "A block needs exactly one tier, and it must be one of the design system's tiers.",
      },
    ]);
  });

  it("reports a tier that is not a tier, with the value", async () => {
    const { violations } = await checkShapes(
      [ONTOLOGY, component(`ds:tier ds:global.component.example`)],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([
      {
        thing: "ds:global.component.example",
        message:
          "A block needs exactly one tier, and it must be one of the design system's tiers.",
        value: "ds:global.component.example",
      },
    ]);
  });

  it("names a record held in a blank node by its holder, and keeps warnings apart", async () => {
    const { violations, warnings } = await checkShapes(
      [
        ONTOLOGY,
        component(
          `ds:tier ds:global ; ds:hasProperty [ a ds:Property ; ds:name "size" ; ds:optional "Yes" ]`,
        ),
      ],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([]);
    expect(warnings).toEqual([
      {
        thing: "ds:global.component.example › hasProperty",
        message:
          "A block property's optional flag should be a boolean (true or false), not text.",
        value: "Yes",
      },
    ]);
  });

  it("names a blank node nothing holds by its label, and falls back to the component without a message", async () => {
    const { violations } = await checkShapes(
      [{ content: `${PREFIXES} [] a ds:Thing .` }],
      [
        {
          content: `${PREFIXES} ds:ThingShape a sh:NodeShape ; sh:targetClass ds:Thing ;
            sh:property [ sh:path ds:name ; sh:minCount 1 ] .`,
        },
      ],
    );
    expect(violations).toHaveLength(1);
    expect(violations[0].thing).toMatch(/^_:/);
    expect(violations[0].message).toBe(
      "http://www.w3.org/ns/shacl#MinCountConstraintComponent",
    );
  });
});

describe("formatFindings", () => {
  it("groups by message, most frequent first, with each thing and value", () => {
    expect(
      formatFindings([
        { thing: "ds:a", message: "B is rarer." },
        { thing: "ds:b", message: "A is common.", value: "x" },
        { thing: "ds:c", message: "A is common." },
      ]),
    ).toBe(
      [
        "2 × A is common.",
        "  ds:b → x",
        "  ds:c",
        "1 × B is rarer.",
        "  ds:a",
      ].join("\n"),
    );
  });

  it("lists at most the limit under one message and counts the rest", () => {
    expect(
      formatFindings(
        [
          { thing: "ds:a", message: "M." },
          { thing: "ds:b", message: "M." },
          { thing: "ds:c", message: "M." },
        ],
        2,
      ),
    ).toBe(["3 × M.", "  ds:a", "  ds:b", "  … and 1 more"].join("\n"));
  });

  it("orders groups of equal size by message", () => {
    expect(
      formatFindings([
        { thing: "ds:a", message: "Z." },
        { thing: "ds:b", message: "A." },
      ]),
    ).toBe(["1 × A.", "  ds:b", "1 × Z.", "  ds:a"].join("\n"));
  });
});
