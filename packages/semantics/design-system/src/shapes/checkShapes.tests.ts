import { join } from "node:path";
import { readSources } from "@canonical/ke/node";
import { describe, expect, it } from "vitest";
import {
  checkShapes,
  formatFindings,
  packageShapes,
  packageSources,
  type ShapeFinding,
} from "./checkShapes.js";

const ROOT = join(import.meta.dirname, "..", "..");
const ONTOLOGY = readSources({
  patterns: ["definitions/ontology.ttl"],
  cwd: ROOT,
});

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

/** The least the committed shapes and data hold; a check below this saw nothing. */
const COMMITTED = { nodeShapes: 15, focusNodes: 1000 };

describe("checkShapes, over the committed graph", () => {
  it("finds no violation, and prints what is not met yet", async () => {
    const { violations, warnings } = await checkShapes(
      packageSources(ROOT),
      packageShapes(ROOT),
      COMMITTED,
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

  it("flags the instances typed with a class the ontology does not declare", async () => {
    const { warnings } = await checkShapes(
      packageSources(ROOT),
      packageShapes(ROOT),
      COMMITTED,
    );
    expect(
      warnings
        .filter(({ property }) => property === "type")
        .map(({ thing, value }) => `${thing} → ${value}`)
        .sort(),
    ).toEqual([
      "ds:apps_lxd.view.network_topology → ds:View",
      "ds:global.view.settings_view → ds:View",
    ]);
  });
});

describe("checkShapes, over nothing", () => {
  it("refuses shapes that hold fewer node shapes than expected", async () => {
    await expect(
      checkShapes(
        packageSources(ROOT),
        readSources({
          patterns: ["definitions/missing-shapes-*.ttl"],
          cwd: ROOT,
        }),
        COMMITTED,
      ),
    ).rejects.toThrow(
      "The shapes hold 0 node shape(s) with a target, fewer than the 15 expected: is the shapes file missing or empty?",
    );
  });

  it("refuses a graph with no data", async () => {
    await expect(
      checkShapes(ONTOLOGY, packageShapes(ROOT), COMMITTED),
    ).rejects.toThrow(
      "The graph holds 0 node(s) the shapes target, fewer than the 1000 expected: is data/ missing or empty?",
    );
  });

  it("refuses an empty graph even with the default minimum", async () => {
    await expect(checkShapes(ONTOLOGY, packageShapes(ROOT))).rejects.toThrow(
      "is data/ missing or empty?",
    );
  });
});

describe("checkShapes, over a broken graph", () => {
  it("reports a block with no tier as a violation", async () => {
    const { violations } = await checkShapes(
      [...ONTOLOGY, component(`ds:summary "An example."`)],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([
      {
        thing: "ds:global.component.example",
        property: "tier",
        message:
          "A block needs exactly one tier, and it must be one of the design system's tiers.",
      },
    ]);
  });

  it("reports a tier that is not a tier, with the value", async () => {
    const { violations } = await checkShapes(
      [...ONTOLOGY, component(`ds:tier ds:global.component.example`)],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([
      {
        thing: "ds:global.component.example",
        property: "tier",
        message:
          "A block needs exactly one tier, and it must be one of the design system's tiers.",
        value: "ds:global.component.example",
      },
    ]);
  });

  it("names a record held in a blank node by its holder, and keeps warnings apart", async () => {
    const { violations, warnings } = await checkShapes(
      [
        ...ONTOLOGY,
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
        property: "optional",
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

describe("checkShapes, over what the ontology states and no more", () => {
  /** The findings for one component, as `severity: property → value`. */
  const findings = async (body: string, extra = "") => {
    const { violations, warnings } = await checkShapes(
      [...ONTOLOGY, { content: `${component(body).content}\n${extra}` }],
      packageShapes(ROOT),
    );
    const word = (severity: string) => (f: ShapeFinding) =>
      `${severity}: ${f.thing} ${f.property ?? ""}${f.value === undefined ? "" : ` → ${f.value}`}`;
    return [
      ...violations.map(word("violation")),
      ...warnings.map(word("warning")),
    ];
  };

  it("accepts a sort written as an integer or a decimal", async () => {
    expect(
      await findings(
        "ds:tier ds:global",
        'ds:global ds:sort 2 . ds:apps a ds:Tier ; ds:name "Apps" ; ds:sort 2.5 .',
      ),
    ).toEqual([]);
  });

  it("accepts a version typed with the ontology's semver datatype, and checks its form", async () => {
    expect(
      await findings(`ds:tier ds:global ; ds:version "1.2.3"^^ds:SemverString`),
    ).toEqual([]);
    expect(await findings(`ds:tier ds:global ; ds:version "1.2"`)).toEqual([
      "violation: ds:global.component.example version → 1.2",
    ]);
  });

  it("only warns about the form of a Figma or GitHub link", async () => {
    expect(
      await findings(
        `ds:tier ds:global ; ds:figmaLink "https://figma.com"^^xsd:anyURI ; ds:changeLog [ a ds:ChangeLogEntry ; ds:timestamp "2026-01-01T00:00:00Z"^^xsd:dateTime ; ds:change "Adds it." ; ds:owner "A" ; ds:changeType "addition" ; ds:githubLink "https://www.github.com/canonical/x"^^xsd:anyURI ]`,
      ),
    ).toEqual([
      "warning: ds:global.component.example figmaLink → https://figma.com",
      "warning: ds:global.component.example › changeLog githubLink → https://www.github.com/canonical/x",
    ]);
  });

  it("only warns about a documentation stage outside the documentation-status category", async () => {
    expect(
      await findings(
        "ds:tier ds:global ; ds:documentationStage ds:tag.example",
        `ds:tag.example a ds:Tag ; ds:name "Example" ; ds:category ds:tagcategory.example ; ds:whenToApply "Now." ; ds:whenToRemove "Later." .
         ds:tagcategory.example a ds:TagCategory ; ds:name "Example" .`,
      ),
    ).toEqual([
      "warning: ds:global.component.example documentationStage → ds:tag.example",
    ]);
  });

  it("holds a variant to every block requirement", async () => {
    const { violations } = await checkShapes(
      [
        ...ONTOLOGY,
        {
          content: `${PREFIXES} ds:global.variant.example a ds:Variant ; ds:name "Example+Dense" .`,
        },
      ],
      packageShapes(ROOT),
    );
    expect(
      violations.map(({ thing, property }) => `${thing} ${property}`),
    ).toEqual(["ds:global.variant.example tier"]);
  });

  it("warns about an instance typed with a class the ontology does not declare", async () => {
    const { violations, warnings } = await checkShapes(
      [
        ...ONTOLOGY,
        component("ds:tier ds:global"),
        { content: `${PREFIXES} ds:global.view.example a ds:View .` },
      ],
      packageShapes(ROOT),
    );
    expect(violations).toEqual([]);
    expect(warnings).toEqual([
      {
        thing: "ds:global.view.example",
        property: "type",
        message:
          "An instance should be typed with a class the design-system ontology declares; no shape checks this one.",
        value: "ds:View",
      },
    ]);
  });

  it("names an inverse path by the property it inverts", async () => {
    const { violations } = await checkShapes(
      [
        ...ONTOLOGY,
        {
          content: `${PREFIXES} @prefix anatomy: <https://anatomy.canonical.com/> .
            ds:global a ds:Tier ; ds:name "Global" .
            ds:global.component.x a ds:Component ; ds:name "X" ; ds:tier ds:global .
            [] a ds:TokenBinding ; ds:viaBlock ds:global.component.x ; ds:node "$root" ; anatomy:styleKey "k" ;
               anatomy:styleState "default" ; ds:rank 1 ; ds:consumesSymbol ds:s .`,
        },
      ],
      packageShapes(ROOT),
    );
    expect(violations.map(({ property }) => property)).toEqual([
      "^hasTokenBinding",
    ]);
  });
});

describe("checkShapes, over a path that is not one property", () => {
  it("names no property for a sequence path or the inverse of one", async () => {
    const { violations } = await checkShapes(
      [{ content: `${PREFIXES} ds:thing a ds:Thing .` }],
      [
        {
          content: `${PREFIXES} ds:ThingShape a sh:NodeShape ; sh:targetClass ds:Thing ;
            sh:property [ sh:path ( ds:a ds:b ) ; sh:minCount 1 ] ;
            sh:property [ sh:path [ sh:inversePath ( ds:a ds:b ) ] ; sh:minCount 1 ] .`,
        },
      ],
    );
    expect(violations.map(({ property }) => property)).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe("formatFindings", () => {
  it("names the property after the thing", () => {
    expect(
      formatFindings([
        { thing: "ds:a", property: "tier", message: "M.", value: "x" },
        { thing: "ds:b", property: "name", message: "M." },
      ]),
    ).toBe(["2 × M.", "  ds:a: tier → x", "  ds:b: name"].join("\n"));
  });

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
