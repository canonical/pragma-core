/**
 * The catalogue is a well-formed graph package: its manifest names its
 * folders, every Turtle file parses, the data uses only terms the definitions
 * declare, every reference lands on a record, and the records meet their
 * shapes.
 *
 * Folders are read, never lists of filenames, so a new file is covered the
 * moment it is written.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ConstructResult,
  createStore,
  type SourceSpec,
  sparql,
  type Term,
} from "@canonical/ke";
import { describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const SCHEMA = "https://schema.org/";
const GRAPHQL = "https://pragma.canonical.com/graphql#";
const RECORDS = "https://example.com/catalogue/";
const TYPE = `${RDF}type`;
const VIOLATION = "http://www.w3.org/ns/shacl#Violation";

/** The rule terms the rules file may use: four read today, four proposed. */
const RULE_TERMS = [
  "titleFrom",
  "commentFrom",
  "locationFrom",
  "parentFrom",
  "statusFrom",
  "versionFrom",
].map((term) => `${GRAPHQL}${term}`);

interface Manifest {
  name: string;
  version: string;
  definitions: string;
  data: string;
  skills: string;
  dependencies: Record<string, string>;
}

const manifest: Manifest = JSON.parse(
  readFileSync(join(ROOT, "prism.json"), "utf8"),
);

const turtleFiles = (folder: string): string[] =>
  readdirSync(join(ROOT, folder))
    .filter((file) => file.endsWith(".ttl"))
    .sort()
    .map((file) => join(ROOT, folder, file));

const DEFINITIONS = join(ROOT, manifest.definitions);
const VOCABULARY = [
  join(DEFINITIONS, "schema.ttl"),
  join(DEFINITIONS, "engine.ttl"),
];
const RULES = [join(DEFINITIONS, "rules.ttl")];
const SHAPES = [join(DEFINITIONS, "shapes.ttl")];
const DATA = turtleFiles(manifest.data);

/** Every triple in the given sources, with its terms. */
async function quadsOf(sources: SourceSpec[]) {
  const store = await createStore({ sources });
  try {
    const result = (await store.query(
      sparql`CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }`,
    )) as ConstructResult;
    return result.quads;
  } finally {
    store.dispose();
  }
}

/** The SHACL violations the shapes report on a graph. */
async function violationsOf(sources: SourceSpec[]) {
  const store = await createStore({ sources });
  try {
    const report = await store.validate({ shapes: SHAPES });
    return report.results
      .filter((result) => result.severity === VIOLATION)
      .map(
        (result) =>
          `${result.focus.value}: ${result.messages[0]?.value ?? result.component}`,
      );
  } finally {
    store.dispose();
  }
}

const iri = (term: Term): string | undefined =>
  term.termType === "NamedNode" ? term.value : undefined;

const vocabulary = await quadsOf(VOCABULARY);
const rules = await quadsOf(RULES);
const data = await quadsOf(DATA);

const typesOf = (quads: typeof data) => {
  const types = new Map<string, Set<string>>();
  for (const { subject, predicate, object } of quads) {
    if (predicate.value === TYPE && iri(object)) {
      const set = types.get(subject.value) ?? new Set<string>();
      set.add(object.value);
      types.set(subject.value, set);
    }
  }
  return types;
};
const vocabularyTypes = typesOf(vocabulary);
const recordTypes = typesOf(data);

const isA = (types: Map<string, Set<string>>, term: string, type: string) =>
  types.get(term)?.has(type) ?? false;
const CLASSES = [...vocabularyTypes]
  .filter(([, types]) => types.has(`${RDFS}Class`))
  .map(([term]) => term);
const PROPERTIES = [...vocabularyTypes]
  .filter(([, types]) => types.has(`${RDF}Property`))
  .map(([term]) => term);
const INDIVIDUALS = [...vocabularyTypes]
  .filter(([, types]) => [...types].some((type) => CLASSES.includes(type)))
  .map(([term]) => term);
const OBJECT_PROPERTIES = PROPERTIES.filter((property) =>
  isA(vocabularyTypes, property, `${OWL}ObjectProperty`),
);

const valuesOf = (subject: string, property: string) =>
  data
    .filter(
      (quad) =>
        quad.subject.value === subject && quad.predicate.value === property,
    )
    .map((quad) => quad.object);

describe("the manifest", () => {
  it("has exactly the keys a graph package declares", () => {
    expect(Object.keys(manifest).sort()).toEqual(
      [
        "data",
        "definitions",
        "dependencies",
        "name",
        "skills",
        "version",
      ].sort(),
    );
    expect(manifest.dependencies).toEqual({});
  });

  it("names three folders that exist", () => {
    for (const folder of [
      manifest.definitions,
      manifest.data,
      manifest.skills,
    ]) {
      expect(statSync(join(ROOT, folder)).isDirectory()).toBe(true);
    }
  });
});

describe("every Turtle file parses", () => {
  const files = [
    ...turtleFiles(manifest.definitions),
    ...turtleFiles(manifest.data),
  ];

  it("finds files in both folders", () => {
    expect(turtleFiles(manifest.definitions).length).toBeGreaterThan(0);
    expect(DATA.length).toBeGreaterThan(0);
  });

  it.each(files)("%s", async (file) => {
    expect((await quadsOf([file])).length).toBeGreaterThan(0);
  });
});

describe("the definitions", () => {
  it("are a Schema.org subset: 11 classes, 12 availability values and 21 properties", () => {
    expect(CLASSES).toHaveLength(11);
    expect(
      INDIVIDUALS.filter((term) =>
        isA(vocabularyTypes, term, `${SCHEMA}ItemAvailability`),
      ),
    ).toHaveLength(12);
    expect(PROPERTIES).toHaveLength(21);
    for (const term of [...CLASSES, ...INDIVIDUALS, ...PROPERTIES]) {
      expect(term.startsWith(SCHEMA)).toBe(true);
    }
  });

  it("type every class and property for the engine", () => {
    for (const term of CLASSES) {
      expect(isA(vocabularyTypes, term, `${OWL}Class`), term).toBe(true);
    }
    for (const term of PROPERTIES) {
      const typed =
        isA(vocabularyTypes, term, `${OWL}ObjectProperty`) ||
        isA(vocabularyTypes, term, `${OWL}DatatypeProperty`);
      expect(typed, term).toBe(true);
    }
  });

  it("add statements only about terms the subset defines", () => {
    const defined = new Set([...CLASSES, ...PROPERTIES, ...INDIVIDUALS]);
    for (const { subject } of vocabulary) {
      expect(defined.has(subject.value), subject.value).toBe(true);
    }
  });
});

describe("the rules", () => {
  it("use only rule terms, from a defined class to a defined property", () => {
    expect(rules.length).toBeGreaterThan(0);
    for (const { subject, predicate, object } of rules) {
      expect(CLASSES, subject.value).toContain(subject.value);
      expect(RULE_TERMS, predicate.value).toContain(predicate.value);
      expect(PROPERTIES, object.value).toContain(object.value);
    }
  });
});

describe("the data", () => {
  it("uses only defined classes and properties", () => {
    for (const { predicate, object } of data) {
      if (predicate.value === TYPE) {
        expect(CLASSES, object.value).toContain(object.value);
      } else {
        expect(PROPERTIES, predicate.value).toContain(predicate.value);
      }
    }
  });

  it("names every record under the example namespace, with no blank node", () => {
    for (const { subject, object } of data) {
      expect(subject.termType).toBe("NamedNode");
      expect(subject.value.startsWith(RECORDS), subject.value).toBe(true);
      expect(object.termType).not.toBe("BlankNode");
    }
  });

  it("holds 41 records, in these classes", () => {
    const counts: Record<string, number> = {};
    for (const types of recordTypes.values()) {
      for (const type of types) {
        const name = type.slice(SCHEMA.length);
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }
    expect(counts).toEqual({
      Brand: 3,
      Organization: 2,
      ProductGroup: 3,
      Product: 15,
      Offer: 12,
      Review: 6,
    });
    expect(recordTypes.size).toBe(41);
  });

  it("gives every record a name in English", () => {
    for (const record of recordTypes.keys()) {
      const english = valuesOf(record, `${SCHEMA}name`).filter(
        (name) => name.termType === "Literal" && name.language === "en",
      );
      expect(english, record).toHaveLength(1);
    }
  });

  it("gives a handful of records a French name, so languages show", () => {
    const french = [...recordTypes.keys()].filter((record) =>
      valuesOf(record, `${SCHEMA}name`).some(
        (name) => name.termType === "Literal" && name.language === "fr",
      ),
    );
    expect(french.length).toBeGreaterThanOrEqual(5);
  });

  it("points every reference at a record, or at an availability value", () => {
    for (const { subject, predicate, object } of data) {
      if (!OBJECT_PROPERTIES.includes(predicate.value)) {
        continue;
      }
      const target = iri(object);
      expect(target, `${subject.value} ${predicate.value}`).toBeDefined();
      const exists =
        recordTypes.has(target as string) ||
        INDIVIDUALS.includes(target as string);
      expect(exists, `${subject.value} → ${target}`).toBe(true);
    }
  });

  it("states literal values only through literal-valued properties", () => {
    for (const { predicate, object } of data) {
      if (predicate.value === TYPE) {
        continue;
      }
      const literal = object.termType === "Literal";
      expect(literal, `${predicate.value} → ${object.value}`).toBe(
        !OBJECT_PROPERTIES.includes(predicate.value),
      );
    }
  });

  it.each([
    ["hasVariant", "isVariantOf"],
    ["review", "itemReviewed"],
  ])("states %s and %s as each other's inverse", (forward, backward) => {
    const pairs = (property: string, flip: boolean) =>
      data
        .filter((quad) => quad.predicate.value === `${SCHEMA}${property}`)
        .map((quad) =>
          flip
            ? `${quad.object.value} ${quad.subject.value}`
            : `${quad.subject.value} ${quad.object.value}`,
        )
        .sort();
    expect(pairs(forward, false)).toEqual(pairs(backward, true));
    expect(pairs(forward, false).length).toBeGreaterThan(0);
  });

  it("spreads the offers over seven availability values", () => {
    const used = new Set(
      data
        .filter((quad) => quad.predicate.value === `${SCHEMA}availability`)
        .map((quad) => quad.object.value.slice(SCHEMA.length)),
    );
    expect([...used].sort()).toEqual([
      "BackOrder",
      "Discontinued",
      "InStock",
      "LimitedAvailability",
      "OutOfStock",
      "PreOrder",
      "SoldOut",
    ]);
  });

  it("writes dates and prices with their datatypes", () => {
    const datatypes: Record<string, string> = {
      releaseDate: `${XSD}date`,
      validFrom: `${XSD}date`,
      price: `${XSD}decimal`,
    };
    for (const { predicate, object } of data) {
      const expected = datatypes[predicate.value.slice(SCHEMA.length)];
      if (expected && object.termType === "Literal") {
        expect(object.datatype).toBe(expected);
      }
    }
  });
});

describe("the shapes", () => {
  it("find no violation in the catalogue", async () => {
    expect(await violationsOf([...VOCABULARY, ...DATA])).toEqual([]);
  });

  it("report a record with no name, and an offer with an unknown availability", async () => {
    const broken = {
      content: `
        @prefix schema: <https://schema.org/> .
        @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
        <${RECORDS}brand/unnamed> a schema:Brand ;
          schema:description "A brand with no name."@en .
        <${RECORDS}offer/unknown> a schema:Offer ;
          schema:name "An offer of nothing."@en ;
          schema:price "1.00"^^xsd:decimal ;
          schema:priceCurrency "GBP" ;
          schema:availability schema:Unknown ;
          schema:validFrom "2026-01-01"^^xsd:date ;
          schema:seller <${RECORDS}organization/wexmoor-trading> .
      `,
    };
    // The missing name breaks two constraints: a name at all, and one in English.
    expect(await violationsOf([...VOCABULARY, ...DATA, broken])).toEqual([
      `${RECORDS}brand/unnamed: A record needs a name in English, and at most one name per language.`,
      `${RECORDS}brand/unnamed: A record needs a name in English, and at most one name per language.`,
      `${RECORDS}offer/unknown: An offer has exactly one availability, one of the twelve ItemAvailability values.`,
      `${RECORDS}offer/unknown: An offer is an offer of exactly one product.`,
    ]);
  });
});
