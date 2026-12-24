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
  type InlineSource,
  type Quad,
  sparql,
  type Term,
} from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { compile, executeLocal } from "@canonical/ke-graphql";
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

/** The sources of files given by absolute path. */
const sourcesOf = (files: string[]): InlineSource[] =>
  readSources({ patterns: files, cwd: ROOT });

/** Every triple in the given sources, with its terms. */
async function quadsOf(sources: InlineSource[]): Promise<Quad[]> {
  const store = await createStore({ engine: await loadEngine(), sources });
  const result = (await store.query(
    sparql`CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }`,
  )) as ConstructResult;
  return result.quads;
}

/** The shapes' results on a graph, by severity, worded `focus: message`. */
async function resultsOf(sources: InlineSource[]) {
  const store = await createStore({ engine: await loadEngine(), sources });
  const report = await store.validate({ shapes: sourcesOf(SHAPES) });
  const worded = (severity: string) =>
    report.results
      .filter((result) => result.severity === `${SH}${severity}`)
      .map(
        (result) =>
          `${result.focus.value.slice(RECORDS.length)}: ${result.messages[0]?.value ?? result.component}`,
      );
  return { violations: worded("Violation"), warnings: worded("Warning") };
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

const vocabulary = await quadsOf(sourcesOf(VOCABULARY));
const rules = await quadsOf(sourcesOf(RULES));
const data = await quadsOf(sourcesOf(DATA));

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
/** The records: named subjects. The blank nodes are the embedded ratings. */
const recordTypes = typesOf(
  data.filter((quad) => quad.subject.termType === "NamedNode"),
);
const embedded = data.filter((quad) => quad.subject.termType === "BlankNode");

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
    expect((await quadsOf(sourcesOf([file]))).length).toBeGreaterThan(0);
  });
});

describe("the definitions", () => {
  it("hold the Schema.org 30.1 triples they were extracted with", async () => {
    expect(readFileSync(SCHEMA_TTL, "utf8")).toMatch(
      /^# Vocabulary terms derived from Schema\.org \(https:\/\/schema\.org\), version 30\.1\n/,
    );
    const lines = (await quadsOf(sourcesOf([SCHEMA_TTL])))
      .map(canonicalLine)
      .sort();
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
  const projection = rules.filter(
    (quad) => !RULE_TERMS.includes(quad.predicate.value),
  );
  const slotRules = rules.filter((quad) => !projection.includes(quad));

  it("name the prefix for Schema.org and mark ratings embedded", () => {
    expect(projection.map(canonicalLine).sort()).toEqual([
      `<${SCHEMA}> <${GRAPHQL}prefix> "schema"^^<${XSD}string> .`,
      `<${SCHEMA}Rating> <${GRAPHQL}embeddable> "true"^^<${XSD}boolean> .`,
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

  it("names every record under the example namespace; only ratings are blank nodes", () => {
    for (const { subject, predicate, object } of data) {
      if (subject.termType === "NamedNode") {
        expect(subject.value.startsWith(RECORDS), subject.value).toBe(true);
      }
      if (object.termType === "BlankNode") {
        expect(predicate.value).toBe(`${SCHEMA}reviewRating`);
      }
    }
    const ratings = new Set(embedded.map((quad) => quad.subject.value));
    expect(ratings.size).toBe(7);
    for (const rating of ratings) {
      const types = embedded
        .filter(
          (quad) =>
            quad.subject.value === rating && quad.predicate.value === TYPE,
        )
        .map((quad) => quad.object.value);
      expect(types).toEqual([`${SCHEMA}Rating`]);
    }
  });

  it("holds 42 records, in these classes", () => {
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
      Review: 7,
    });
    expect(recordTypes.size).toBe(42);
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
      if (predicate.value === `${SCHEMA}reviewRating`) {
        expect(object.termType).toBe("BlankNode");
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
    };
    for (const { predicate, object } of data) {
      const expected = datatypes[predicate.value.slice(SCHEMA.length)];
      if (expected) {
        expect(object.termType === "Literal" && object.datatype).toBe(expected);
      }
    }
    // A rating is written as a decimal: 4.0, or 4.5 for half a star.
    const ratings = data
      .filter((quad) =>
        [`${SCHEMA}ratingValue`, `${SCHEMA}bestRating`].includes(
          quad.predicate.value,
        ),
      )
      .map(
        (quad) => quad.object.termType === "Literal" && quad.object.datatype,
      );
    expect(ratings).toHaveLength(14);
    expect(new Set(ratings)).toEqual(new Set([`${XSD}decimal`]));
  });
});

describe("the shapes", () => {
  it("find no violation in the catalogue, and the two deliberate warnings", async () => {
    expect(await resultsOf(sourcesOf([...VOCABULARY, ...DATA]))).toEqual({
      violations: [],
      warnings: [
        "product/arnvale-kettle-1-7l-black: A product has no description yet.",
        "product/pellory-lamp-clay: A product has no description yet.",
      ],
    });
  });

  it("report a record with no name, a group that is a variant, and an offer that breaks its terms", async () => {
    const broken = {
      content: `
        @prefix schema: <https://schema.org/> .
        <${RECORDS}brand/unnamed> a schema:Brand ;
          schema:description "A brand with no name."@en .
        <${RECORDS}group/arnvale-kettle> schema:isVariantOf <${RECORDS}group/tolbeck-storage-jar> .
        <${RECORDS}offer/unknown> a schema:Offer ;
          schema:name "An offer of nothing."@en ;
          schema:price 12 ;
          schema:priceCurrency "GBP" ;
          schema:eligibleRegion "UK" ;
          schema:availability schema:Unknown .
      `,
    };
    const { violations } = await resultsOf([
      ...sourcesOf([...VOCABULARY, ...DATA]),
      broken,
    ]);
    // A whole-number price is accepted; "UK" is not the code for the United
    // Kingdom, which is GB.
    expect(violations).toEqual([
      "brand/unnamed: A record has a name.",
      "brand/unnamed: A record has a name in English.",
      "group/arnvale-kettle: A product group is not a variant of anything.",
      "group/arnvale-kettle: A variant has a release date.",
      "group/arnvale-kettle: A variant has a SKU.",
      "offer/unknown: An availability is one of the ItemAvailability values.",
      "offer/unknown: A region is an ISO 3166-1 alpha-2 code; the United Kingdom is GB, not UK.",
      "offer/unknown: An offer names what it offers.",
    ]);
  });
});

describe("the compiled schema", async () => {
  const store = await createStore({
    engine: await loadEngine(),
    sources: sourcesOf([...VOCABULARY, ...RULES, ...SHAPES, ...DATA]),
  });
  const compiled = await compile(store, {});

  /** Run a query against the compiled schema; fail on any error. */
  async function query(source: string) {
    const result = await executeLocal({
      schema: compiled.schema,
      source,
      contextValue: compiled.createContext(store),
    });
    if (!("data" in result)) {
      throw new Error("expected a single result, not an incremental one");
    }
    expect(result.errors).toBeUndefined();
    // biome-ignore lint/suspicious/noExplicitAny: each test reads the result by the shape of its own query
    return result.data as Record<string, any>;
  }

  /**
   * The field a property answers to on a class, and whether it is single,
   * read through every page of the class's properties.
   */
  async function fieldOf(cls: string, property: string) {
    const entries: {
      name: string;
      singular: boolean;
      property: { uri: string };
    }[] = [];
    let after: string | null = null;
    do {
      const data = await query(
        `{ ontologyClass(uri: "${cls}") { properties(first: 100, after: ${JSON.stringify(after)}) {
          edges { node { name singular property { uri } } }
          pageInfo { hasNextPage endCursor }
        } } }`,
      );
      const page = data.ontologyClass.properties;
      entries.push(
        ...page.edges.map(
          (edge: { node: (typeof entries)[number] }) => edge.node,
        ),
      );
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after !== null);
    return entries.find((entry) => entry.property.uri === property) as {
      name: string;
      singular: boolean;
    };
  }

  it("compiles with the shapes loaded and no error-level diagnostic", () => {
    expect(
      compiled.diagnostics.filter(
        (diagnostic) => diagnostic.severity === "error",
      ),
    ).toEqual([]);
  });

  /**
   * Language-tagged text (name, description, review body) holds one value per
   * language and is read through a lang argument instead, tested below.
   */
  const tagged = (property: string) =>
    data.some(
      (quad) =>
        quad.predicate.value === property &&
        quad.object.termType === "Literal" &&
        quad.object.language !== undefined,
    );

  it("returns every value of every untagged literal property a record holds several of", async () => {
    const counts = new Map<string, number>();
    for (const { subject, predicate, object } of data) {
      if (
        subject.termType === "NamedNode" &&
        object.termType === "Literal" &&
        !tagged(predicate.value)
      ) {
        const key = `${subject.value} ${predicate.value}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const several = [...counts].filter(([, count]) => count > 1);
    expect(several.length).toBeGreaterThan(0);
    for (const [key, count] of several) {
      const [record, property] = key.split(" ") as [string, string];
      const cls = [...(recordTypes.get(record) ?? [])][0] as string;
      const field = await fieldOf(cls, property);
      expect(field.singular, key).toBe(false);
      const type = cls.slice(SCHEMA.length);
      const values = await query(
        `{ node(id: "${record}") { ... on ${type} { ${field.name} } } }`,
      );
      expect(values.node[field.name], key).toHaveLength(count);
    }
  });

  it("makes a field a list wherever a record holds several untagged values", async () => {
    const counts = new Map<string, number>();
    for (const { subject, predicate } of data) {
      if (
        subject.termType === "NamedNode" &&
        predicate.value !== TYPE &&
        !tagged(predicate.value)
      ) {
        const key = `${subject.value} ${predicate.value}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    for (const [key, count] of counts) {
      if (count < 2) continue;
      const [record, property] = key.split(" ") as [string, string];
      for (const cls of recordTypes.get(record) ?? []) {
        expect((await fieldOf(cls, property)).singular, key).toBe(false);
      }
    }
  });

  it("answers a name, a description and a review body in the language asked, falling back to English", async () => {
    const data = await query(`{
      review(uri: "${RECORDS}review/tolbeck-jar-1l-seal") {
        name
        fr: name(lang: "fr")
        de: name(lang: "de")
        reviewBody
        bodyFr: reviewBody(lang: "fr")
      }
      productGroup(uri: "${RECORDS}group/arnvale-kettle") {
        description
        descriptionFr: description(lang: "fr")
        descriptionDe: description(lang: "de")
      }
    }`);
    expect(data.review.name).toBe("Keeps coffee beans fresh");
    expect(data.review.fr).toBe("Garde le café en grains frais");
    expect(data.review.de).toBe("Keeps coffee beans fresh");
    expect(data.review.reviewBody).toMatch(/^The seal keeps/);
    expect(data.review.bodyFr).toMatch(/^Le joint garde/);
    expect(data.productGroup.description).toMatch(
      /^A cordless electric kettle/,
    );
    expect(data.productGroup.descriptionFr).toMatch(/^Bouilloire électrique/);
    expect(data.productGroup.descriptionDe).toBe(data.productGroup.description);
  });

  it("returns a brand as a record, not an IRI", async () => {
    const data = await query(
      `{ product(uri: "${RECORDS}product/tolbeck-jar-1l") { brands(first: 5) { edges { node { __typename uri } } } } }`,
    );
    expect(data.product.brands.edges).toEqual([
      { node: { __typename: "Brand", uri: `${RECORDS}brand/tolbeck` } },
    ]);
  });

  it("returns each review's rating inline, with its value and best value as numbers", async () => {
    const type = await query(
      `{ __type(name: "Rating") { fields { name type { name } } } }`,
    );
    const scalars = Object.fromEntries(
      type.__type.fields.map(
        (field: { name: string; type: { name: string } }) => [
          field.name,
          field.type.name,
        ],
      ),
    );
    expect(scalars.ratingValue).toBe("Float");
    expect(scalars.bestRating).toBe("Float");

    const data = await query(
      `{ reviews(first: 10) { edges { node { uri reviewRating { ratingValue bestRating } } } } }`,
    );
    const ratings = data.reviews.edges.map(
      (edge: { node: { uri: string; reviewRating: unknown } }) => [
        edge.node.uri.slice(RECORDS.length),
        edge.node.reviewRating,
      ],
    );
    expect(Object.fromEntries(ratings)).toEqual({
      "review/arnvale-kettle-1-7l-steel-daily": {
        ratingValue: 5,
        bestRating: 5,
      },
      "review/arnvale-kettle-1-7l-steel-lid": {
        ratingValue: 3,
        bestRating: 5,
      },
      "review/arnvale-kettle-1l-steel-compact": {
        ratingValue: 4,
        bestRating: 5,
      },
      "review/pellory-lamp-brass-reading": {
        ratingValue: 4,
        bestRating: 5,
      },
      "review/pellory-lamp-graphite-glare": {
        ratingValue: 4.5,
        bestRating: 5,
      },
      "review/pellory-lamp-sage-cable": { ratingValue: 4, bestRating: 5 },
      "review/tolbeck-jar-1l-seal": { ratingValue: 5, bestRating: 5 },
    });
  });

  it("keeps a product group's variant-of field, which is empty", async () => {
    const field = await fieldOf(
      `${SCHEMA}ProductGroup`,
      `${SCHEMA}isVariantOf`,
    );
    expect(field.name).toBe("variantOf");
    const data = await query(
      `{ productGroup(uri: "${RECORDS}group/arnvale-kettle") { variantOf { uri } } }`,
    );
    expect(data.productGroup.variantOf).toBeNull();
  });
});
