import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ShaclProfileName } from "../../lib/types.js";
import loadShaclSuite from "../shacl/loadShaclSuite.js";
import runShaclCase from "../shacl/runShaclCase.js";

// The W3C SHACL test suites, vendored under ../fixtures/w3c-shacl. Each case
// validates its data graph and compares the report with the expected one as
// RDF graphs (see testing/shacl/formatExpectedReport.ts). A case listed in
// `failures` is expected to fail, for the reason given; the test turns red
// when it starts passing, so the list stays exact.

const FIXTURES = join(import.meta.dirname, "../fixtures/w3c-shacl");

/** Oxigraph rewrites typed literals to a canonical form when it loads them. */
const REWRITE =
  "Oxigraph stores typed literals in canonical form, so the data no longer holds the literal the case is about";

/** SPARQL-based constraint components are not part of this engine. */
const COMPONENTS =
  "needs SPARQL-based constraint components, which are not supported, so the validator that binds the pre-bound ?value is never read";

/** Node expressions are not part of this engine. */
const NODE_EXPRESSIONS =
  "needs SHACL node expressions, which are not supported";

interface Suite {
  name: string;
  profile: ShaclProfileName;
  root: string;
  manifests: string[];
  /** The fewest cases that must pass. */
  minimum: number;
  failures: Record<string, string>;
}

const SUITES: Suite[] = [
  {
    name: "SHACL 1.0 Core",
    profile: "shacl-1.0",
    root: "shacl-1.0",
    manifests: ["core/manifest.ttl"],
    minimum: 95,
    failures: {
      "core/property/datatype-ill-formed": `${REWRITE}: "55"^^xsd:integer and a valid xsd:byte look alike, so an integer in range is accepted as xsd:byte`,
      "core/property/uniqueLang-002": `${REWRITE}: sh:uniqueLang "1"^^xsd:boolean is read back as "true"`,
    },
  },
  {
    name: "SHACL 1.0 SPARQL constraints",
    profile: "shacl-1.0",
    root: "shacl-1.0",
    manifests: ["sparql/node/manifest.ttl", "sparql/property/manifest.ttl"],
    minimum: 5,
    failures: {},
  },
  {
    name: "SHACL 1.0 SPARQL pre-binding",
    profile: "shacl-1.0",
    root: "shacl-1.0",
    manifests: ["sparql/pre-binding/manifest.ttl"],
    minimum: 12,
    failures: {
      "sparql/pre-binding/shapesGraph-001":
        "pre-binds $shapesGraph, which SHACL 1.0 makes optional and this engine refuses: the shapes graph is not a graph of the data",
      "sparql/pre-binding/unsupported-sparql-006": COMPONENTS,
    },
  },
  {
    name: "SHACL 1.2 Core",
    profile: "shacl-1.2",
    root: "shacl-1.2",
    manifests: ["core/manifest.ttl"],
    minimum: 168,
    failures: {
      "core/property/datatype-ill-formed": `${REWRITE}: "55"^^xsd:integer and a valid xsd:byte look alike, so an integer in range is accepted as xsd:byte`,
      "core/node/in-004": `${REWRITE}: "4"^^xsd:byte is read back as "4"^^xsd:integer, a member of sh:in`,
      "core/property/uniqueLang-002": `${REWRITE}: sh:uniqueLang "1"^^xsd:boolean is read back as "true"`,
    },
  },
  {
    name: "SHACL 1.2 SPARQL constraints",
    profile: "shacl-1.2",
    root: "shacl-1.2",
    manifests: ["sparql/node/manifest.ttl", "sparql/property/manifest.ttl"],
    minimum: 15,
    failures: {
      "sparql/node/deactivated-select-001": `${NODE_EXPRESSIONS}: sh:deactivated takes a sh:select expression`,
      "sparql/property/property-select-001": `${NODE_EXPRESSIONS}: sh:values takes a sh:select expression`,
      "sparql/property/property-select-002": `${NODE_EXPRESSIONS}: sh:values takes a sh:select expression`,
      "sparql/property/property-sparqlExpr-001": `${NODE_EXPRESSIONS}: sh:values takes a sh:sparqlExpr expression`,
    },
  },
  {
    name: "SHACL 1.2 SPARQL pre-binding",
    profile: "shacl-1.2",
    root: "shacl-1.2",
    manifests: ["sparql/pre-binding/manifest.ttl"],
    minimum: 12,
    failures: {
      "sparql/pre-binding/unsupported-sparql-006": COMPONENTS,
    },
  },
];

for (const suite of SUITES) {
  const root = join(FIXTURES, suite.root);
  const cases = (
    await Promise.all(
      suite.manifests.map((manifest) =>
        loadShaclSuite(root, join(root, manifest)),
      ),
    )
  ).flat();

  describe(suite.name, () => {
    it(`passes at least ${suite.minimum} of its ${cases.length} cases`, () => {
      const ids = cases.map((testCase) => testCase.id);
      expect(
        ids.filter((id) => !(id in suite.failures)).length,
      ).toBeGreaterThanOrEqual(suite.minimum);
      for (const id of Object.keys(suite.failures)) expect(ids).toContain(id);
    });

    for (const testCase of cases) {
      const reason = suite.failures[testCase.id];
      const test = reason ? it.fails : it;
      test(
        reason ? `${testCase.id} (expected to fail: ${reason})` : testCase.id,
        async () => {
          const outcome = await runShaclCase(testCase, suite.profile);
          expect(outcome.actual).toEqual(outcome.expected);
        },
      );
    }
  });
}

describe("runShaclCase", async () => {
  const root = join(FIXTURES, "shacl-1.2");
  const cases = await loadShaclSuite(
    root,
    join(root, "sparql/node/manifest.ttl"),
  );
  const find = (id: string) => {
    const found = cases.find((testCase) => testCase.id === id);
    if (!found) throw new Error(`no case ${id}`);
    return found;
  };

  it("tells a report from an expected failure", async () => {
    const outcome = await runShaclCase(
      { ...find("sparql/node/sparql-001"), failure: true },
      "shacl-1.2",
    );
    expect(outcome).toEqual({ expected: ["failure"], actual: ["report"] });
  });

  it("tells a failure from an expected report", async () => {
    const outcome = await runShaclCase(
      { ...find("sparql/node/sparql-failure-001"), failure: false },
      "shacl-1.2",
    );
    expect(outcome.actual[0]).toMatch(/^failure: /);
  });
});
