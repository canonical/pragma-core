/**
 * The catalogue is a well-formed graph package: its manifest names its
 * folders, every Turtle file parses, the vocabulary is the Schema.org release
 * it claims, the data uses only terms the definitions declare, every
 * reference lands on a record, and the records meet their shapes.
 *
 * Folders are read, never lists of filenames, so a new file is covered the
 * moment it is written.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ConstructResult,
  createStore,
  type Quad,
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
const SH = "http://www.w3.org/ns/shacl#";
const SCHEMA = "https://schema.org/";
const GRAPHQL = "https://pragma.canonical.com/graphql#";
const RECORDS = "https://example.com/catalogue/";
const TYPE = `${RDF}type`;

/**
 * The rule terms the rules file may use: `titleFrom` and `commentFrom` are
 * read by the engine today; the four slot terms after them are proposed.
 */
const RULE_TERMS = [
  "titleFrom",
  "commentFrom",
  "locationFrom",
  "parentFrom",
  "statusFrom",
  "versionFrom",
].map((term) => `${GRAPHQL}${term}`);

/**
 * The SHA-256 of `definitions/schema.ttl`'s triples, each written as one
 * line (see `canonicalLine`) and sorted. It changes only when a triple does.
 * To move to a new Schema.org release, regenerate `schema.ttl` from the
 * release's `schemaorg-current-https.ttl` with the same terms, review the
 * diff, update the version in its header, the README and NOTICE, and paste
 * the new hash that this test prints on failure.
 */
const SCHEMA_TTL_SHA256 =
  "a282f99b98a8ac49d8ce639f491c1b62fbcc1c6f287f1839cba51bfbb1a46d55";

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
const SCHEMA_TTL = join(DEFINITIONS, "schema.ttl");
const VOCABULARY = [
  SCHEMA_TTL,
  join(DEFINITIONS, "engine.ttl"),
  join(DEFINITIONS, "catalogue.ttl"),
];
const RULES = [join(DEFINITIONS, "rules.ttl")];
const SHAPES = [join(DEFINITIONS, "shapes.ttl")];
const DATA = turtleFiles(manifest.data);

/** Every triple in the given sources, with its terms. */
async function quadsOf(sources: SourceSpec[]): Promise<Quad[]> {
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

/** The shapes' results on a graph, by severity, worded `focus: message`. */
async function resultsOf(sources: SourceSpec[]) {
  const store = await createStore({ sources });
  try {
    const report = await store.validate({ shapes: SHAPES });
    const worded = (severity: string) =>
      report.results
        .filter((result) => result.severity === `${SH}${severity}`)
        .map(
          (result) =>
            `${result.focus.value.slice(RECORDS.length)}: ${result.messages[0]?.value ?? result.component}`,
        );
    return { violations: worded("Violation"), warnings: worded("Warning") };
  } finally {
    store.dispose();
  }
}

/** One triple as a line: N-Triples terms, literals with JSON escapes. */
function canonicalLine({ subject, predicate, object }: Quad): string {
  const term = (value: Term): string => {
    if (value.termType === "NamedNode") return `<${value.value}>`;
    if (value.termType === "BlankNode") return `_:${value.value}`;
    const tag = value.language
      ? `@${value.language}`
      : `^^<${value.datatype ?? `${XSD}string`}>`;
    return `${JSON.stringify(value.value)}${tag}`;
  };
  return `${term(subject)} ${term(predicate)} ${term(object)} .`;
}

const iri = (term: Term): string | undefined =>
  term.termType === "NamedNode" ? term.value : undefined;

const vocabulary = await quadsOf(VOCABULARY);
const rules = await quadsOf(RULES);
const data = await quadsOf(DATA);

const typesOf = (quads: Quad[]) => {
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

/** A class and every class below it, by the vocabulary's rdfs:subClassOf. */
function withSubclasses(cls: string): Set<string> {
  const found = new Set([cls]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const { subject, predicate, object } of vocabulary) {
      if (
        predicate.value === `${RDFS}subClassOf` &&
        found.has(object.value) &&
        !found.has(subject.value)
      ) {
        found.add(subject.value);
        grew = true;
      }
    }
  }
  return found;
}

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
  it("hold the Schema.org 30.1 triples they were extracted with", async () => {
    const lines = (await quadsOf([SCHEMA_TTL])).map(canonicalLine).sort();
    const hash = createHash("sha256").update(lines.join("\n")).digest("hex");
    expect(lines).toHaveLength(384);
    expect(hash).toBe(SCHEMA_TTL_SHA256);
  });

  it("are a Schema.org subset: 12 classes, 12 availability values and 29 properties", () => {
    expect(CLASSES).toHaveLength(12);
    expect(
      INDIVIDUALS.filter((term) =>
        isA(vocabularyTypes, term, `${SCHEMA}ItemAvailability`),
      ),
    ).toHaveLength(12);
    expect(PROPERTIES).toHaveLength(29);
    for (const term of [...CLASSES, ...INDIVIDUALS, ...PROPERTIES]) {
      expect(term.startsWith(SCHEMA)).toBe(true);
    }
  });

  it("type every class, and every property exactly once, for the engine", () => {
    for (const term of CLASSES) {
      expect(isA(vocabularyTypes, term, `${OWL}Class`), term).toBe(true);
    }
    for (const term of PROPERTIES) {
      const kinds = [`${OWL}ObjectProperty`, `${OWL}DatatypeProperty`].filter(
        (kind) => isA(vocabularyTypes, term, kind),
      );
      expect(kinds, term).toHaveLength(1);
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
  const prefix = rules.filter(
    (quad) => quad.predicate.value === `${GRAPHQL}prefix`,
  );
  const slotRules = rules.filter((quad) => !prefix.includes(quad));

  it("name the prefix for Schema.org", () => {
    expect(prefix.map(canonicalLine)).toEqual([
      `<${SCHEMA}> <${GRAPHQL}prefix> "schema"^^<${XSD}string> .`,
    ]);
  });

  it("use only rule terms, from a defined class to a defined property", () => {
    expect(slotRules.length).toBeGreaterThan(0);
    for (const { subject, predicate, object } of slotRules) {
      expect(CLASSES, subject.value).toContain(subject.value);
      expect(RULE_TERMS, predicate.value).toContain(predicate.value);
      expect(PROPERTIES, object.value).toContain(object.value);
    }
  });

  it("name properties that at least one record of the class has", () => {
    for (const { subject, object } of slotRules) {
      const classes = withSubclasses(subject.value);
      const used = data.some(
        (quad) =>
          quad.predicate.value === object.value &&
          [...(recordTypes.get(quad.subject.value) ?? [])].some((type) =>
            classes.has(type),
          ),
      );
      expect(used, `${subject.value} → ${object.value}`).toBe(true);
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

  it("holds 47 records, in these classes", () => {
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
      Rating: 6,
    });
    expect(recordTypes.size).toBe(47);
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

  it("states literal values only through datatype properties", () => {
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

  const pairs = (property: string, flip: boolean) =>
    data
      .filter((quad) => quad.predicate.value === `${SCHEMA}${property}`)
      .map((quad) =>
        flip
          ? `${quad.object.value} ${quad.subject.value}`
          : `${quad.subject.value} ${quad.object.value}`,
      )
      .sort();

  it.each([
    ["hasVariant", "isVariantOf"],
    ["offers", "itemOffered"],
  ])("states %s and its declared inverse %s both ways", (forward, backward) => {
    expect(pairs(forward, false)).toEqual(pairs(backward, true));
    expect(pairs(forward, false).length).toBeGreaterThan(0);
  });

  it("links each product to its reviews, and each review to its product", () => {
    // Schema.org declares no inverse between review and itemReviewed; the
    // catalogue states both, and they agree.
    expect(pairs("review", false)).toEqual(pairs("itemReviewed", true));
  });

  it("spreads the offers over eight availability values", () => {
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
      "OnlineOnly",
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
      ratingValue: `${XSD}integer`,
      bestRating: `${XSD}integer`,
    };
    for (const { predicate, object } of data) {
      const expected = datatypes[predicate.value.slice(SCHEMA.length)];
      if (expected) {
        expect(object.termType === "Literal" && object.datatype).toBe(expected);
      }
    }
  });
});

describe("the shapes", () => {
  it("find no violation in the catalogue, and the two deliberate warnings", async () => {
    expect(await resultsOf([...VOCABULARY, ...DATA])).toEqual({
      violations: [],
      warnings: [
        "product/arnvale-kettle-1-7l-black: A product has no description yet.",
        "product/pellory-lamp-clay: A product has no description yet.",
      ],
    });
  });

  it("report a record with no name, and an offer that breaks its terms", async () => {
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
          schema:availability schema:Unknown .
      `,
    };
    const { violations } = await resultsOf([...VOCABULARY, ...DATA, broken]);
    expect(violations).toEqual([
      "brand/unnamed: A record has a name.",
      "brand/unnamed: A record has a name in English.",
      "offer/unknown: An availability is one of the twelve ItemAvailability values.",
      "offer/unknown: An offer names what it offers.",
    ]);
  });
});
