// =============================================================================
// Slots end to end: the eight questions every node answers, read from the
// class-to-property rules in the graph and from their standard-vocabulary
// defaults, through a compiled schema and a live store.
// =============================================================================

import { createTestStore } from "@canonical/ke/testing";
import { type GraphQLObjectType, type GraphQLSchema, graphql } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import { type CompilerContext, GRAPHQL } from "../../lib/shared/index.js";
import { assertData, PREFIXES, SLOTS_TTL } from "../index.js";

const EX = "http://example.org/";

let schema: GraphQLSchema;
let context: CompilerContext;
let cleanup: () => void;

beforeAll(async () => {
  const test = await createTestStore({ ttl: SLOTS_TTL, prefixes: PREFIXES });
  cleanup = test.cleanup;
  const result = await compile(test.store, {});
  schema = result.schema;
  context = result.createContext(test.store);
});

afterAll(() => cleanup());

const FACT = "name value node { uri }";
const SLOTS = `slots {
  label category description { text }
  facts { ${FACT} }
  location { ${FACT} } parent { ${FACT} } status { ${FACT} } version { ${FACT} }
}`;

const run = async (
  source: string,
  variableValues?: Record<string, unknown>,
): Promise<Record<string, unknown>> => {
  const result = await graphql({
    schema,
    source,
    variableValues,
    contextValue: context,
  });
  expect(result.errors).toBeUndefined();
  assertData(result);
  return result.data;
};

const slotsOf = async (local: string): Promise<unknown> => {
  const data = await run(
    `query ($id: ID!) { node(id: $id) { _meta { ${SLOTS} } } }`,
    { id: `${EX}${local}` },
  );
  return (data.node as { _meta: { slots: unknown } })._meta.slots;
};

describe("slots from rules in the graph", () => {
  it("answers every slot of a ruled class from the properties it names", async () => {
    expect(await slotsOf("button")).toEqual({
      label: "Button",
      category: "Block",
      description: { text: "Starts an action." },
      // heading and summary answered label and description, alias is
      // multi-valued: what is left, by field name.
      facts: [
        { name: "release", value: "1.2.0", node: null },
        { name: "stage", value: "stable", node: null },
        { name: "weight", value: "3", node: null },
      ],
      location: {
        name: "tier",
        value: `${EX}global`,
        node: { uri: `${EX}global` },
      },
      parent: null,
      status: { name: "stage", value: "stable", node: null },
      version: { name: "release", value: "1.2.0", node: null },
    });
  });

  it("inherits the rules down the tree and lets a subclass add its own", async () => {
    const icon = (await slotsOf("icon")) as Record<string, unknown>;
    expect(icon.category).toBe("Part");
    expect(icon.status).toEqual({ name: "stage", value: "draft", node: null });
    // The parent rule heads its chain: skos:broader is asserted too, and loses.
    expect(icon.parent).toEqual({
      name: "partOf",
      value: `${EX}button`,
      node: { uri: `${EX}button` },
    });
  });

  it("falls back to the default when an instance lacks the ruled property", async () => {
    const label = (await slotsOf("label")) as Record<string, unknown>;
    expect(label.parent).toEqual({
      name: "broader",
      value: `${EX}button`,
      node: { uri: `${EX}button` },
    });
  });

  it("answers null or empty for a ruled class whose instance asserts nothing", async () => {
    expect(await slotsOf("bare")).toEqual({
      label: "bare",
      category: "Block",
      description: null,
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    });
  });

  it("reads description and fact values in the requested language", async () => {
    const data = await run(
      `{ node(id: "${EX}button") { _meta { slots {
          fr: description(lang: "fr") { text }
          location { value(lang: "fr") }
        } } } }`,
    );
    expect(data.node).toEqual({
      _meta: {
        slots: {
          fr: { text: "Lance une action." },
          location: { value: `${EX}global` },
        },
      },
    });
  });

  it("cuts facts to first, treating null as the default and a negative count as none", async () => {
    const data = await run(
      `{ node(id: "${EX}button") { _meta { slots {
          one: facts(first: 1) { name }
          none: facts(first: -1) { name }
          unset: facts(first: null) { name }
        } } } }`,
    );
    expect(data.node).toEqual({
      _meta: {
        slots: {
          one: [{ name: "release" }],
          none: [],
          unset: [{ name: "release" }, { name: "stage" }, { name: "weight" }],
        },
      },
    });
  });
});

describe("the label slot and _meta.title read one chain", () => {
  it.each(["button", "icon", "label", "bare", "first", "second"])(
    "for %s, in two languages",
    async (local) => {
      const data = await run(
        `query ($id: ID!) { node(id: $id) { _meta {
        title fr: title(lang: "fr")
        slots { label fr: label(lang: "fr") }
      } } }`,
        { id: `${EX}${local}` },
      );
      const meta = (
        data.node as {
          _meta: {
            title: string;
            fr: string;
            slots: { label: string; fr: string };
          };
        }
      )._meta;
      expect(meta.slots).toEqual({ label: meta.title, fr: meta.fr });
    },
  );
});

describe("slots from the defaults alone", () => {
  it("reads skos:definition, dcterms:isPartOf and owl:versionInfo with no rule", async () => {
    expect(await slotsOf("first")).toEqual({
      label: "First note",
      category: "Note",
      description: { text: "Defined, not commented." },
      facts: [],
      location: null,
      parent: {
        name: "isPartOf",
        value: `${EX}button`,
        node: { uri: `${EX}button` },
      },
      status: null,
      version: { name: "versionInfo", value: "2", node: null },
    });
  });

  it("prefers skos:broader, and resolves IRIs that name a class", async () => {
    const second = (await slotsOf("second")) as Record<string, unknown>;
    expect(second.description).toEqual({ text: "Described only." });
    expect(second.parent).toEqual({
      name: "broader",
      value: `${EX}Block`,
      node: { uri: `${EX}Block` },
    });
    expect(second.version).toEqual({
      name: "versionInfo",
      value: "http://www.w3.org/2002/07/owl#Class",
      node: { uri: "http://www.w3.org/2002/07/owl#Class" },
    });
  });

  it("answers with a literal over an IRI, and names no node for it", async () => {
    const fourth = (await slotsOf("fourth")) as Record<string, unknown>;
    expect(fourth.parent).toEqual({
      name: "isPartOf",
      value: "a literal wins",
      node: null,
    });
  });

  it("answers null rather than point at an IRI that names no node", async () => {
    const third = (await slotsOf("third")) as Record<string, unknown>;
    expect(third.parent).toBeNull();
  });

  it("never names the node itself as its own parent", async () => {
    const loop = (await slotsOf("loop")) as Record<string, unknown>;
    expect(loop.parent).toEqual({
      name: "isPartOf",
      value: `${EX}first`,
      node: { uri: `${EX}first` },
    });
  });

  it("follows a two-node cycle as stated: a client walking parent must bound its walk", async () => {
    const ping = (await slotsOf("ping")) as Record<string, unknown>;
    const pong = (await slotsOf("pong")) as Record<string, unknown>;
    expect(ping.parent).toMatchObject({ node: { uri: `${EX}pong` } });
    expect(pong.parent).toMatchObject({ node: { uri: `${EX}ping` } });
  });

  it("finds a real parent behind many IRIs that name nothing", async () => {
    // Sixteen dangling IRIs sort before the one that names a node: none of
    // them changes the answer.
    const crowded = (await slotsOf("crowded")) as Record<string, unknown>;
    expect(crowded.parent).toMatchObject({
      name: "broader",
      node: { uri: `${EX}zz-real` },
    });
  });

  it("skips a blank node and falls through to the next default", async () => {
    const fifth = (await slotsOf("fifth")) as Record<string, unknown>;
    expect(fifth.parent).toEqual({
      name: "isPartOf",
      value: `${EX}first`,
      node: { uri: `${EX}first` },
    });
  });
});

describe("slots on values that are not ordinary entities", () => {
  it("answers for a class, whose class is the meta-class", async () => {
    const data = await run(
      `{ ontologyClass(uri: "ex:Block") { _meta { ${SLOTS} } } }`,
    );
    expect(data.ontologyClass).toEqual({
      _meta: {
        slots: {
          label: "Block",
          category: "Class",
          description: { text: "A unit of interface." },
          facts: [],
          location: null,
          parent: null,
          status: null,
          version: null,
        },
      },
    });
  });

  it("answers for an embedded value with no IRI", async () => {
    const data = await run(
      `{ node(id: "${EX}first") { ... on Note { detail { _meta { slots {
          label category facts { name value }
        } } } } } }`,
    );
    expect(data.node).toEqual({
      detail: {
        _meta: {
          slots: {
            label: "Detail",
            category: "Detail",
            facts: [{ name: "code", value: "x = 1" }],
          },
        },
      },
    });
  });
});

describe("the parent of a design-system subcomponent", () => {
  const DS = "https://ds.canonical.com/";
  const parentOf = async (local: string): Promise<unknown> => {
    const data = await run(
      `query ($id: ID!) { node(id: $id) { _meta { slots {
          category parent { name value node { uri } } status { value }
          location { node { uri } }
        } } } }`,
      { id: `${DS}${local}` },
    );
    return (data.node as { _meta: { slots: unknown } })._meta.slots;
  };

  it("names the component it belongs to, and inherits the component's rules", async () => {
    expect(await parentOf("card-header")).toEqual({
      category: "Subcomponent",
      parent: {
        // The field name on this class: a list today, so pluralized.
        name: "parentComponents",
        value: `${DS}card`,
        node: { uri: `${DS}card` },
      },
      status: null,
      location: null,
    });
    expect(await parentOf("card")).toEqual({
      category: "Component",
      parent: null,
      status: { value: "stable" },
      location: { node: { uri: `${EX}global` } },
    });
  });

  it("is null when there is no parent, or when the parent names no node", async () => {
    expect(await parentOf("orphan")).toMatchObject({ parent: null });
    expect(await parentOf("astray")).toMatchObject({ parent: null });
  });

  it("answers the first parent that names a node, in code-point order", async () => {
    expect(await parentOf("shared")).toMatchObject({
      parent: { value: `${DS}card`, node: { uri: `${DS}card` } },
    });
  });
});

describe("slots beside the graph's own classes", () => {
  const compileTtl = async (ttl: string) => {
    const test = await createTestStore({ ttl, prefixes: PREFIXES });
    const result = await compile(test.store, {});
    return { result, context: result.createContext(test.store), test };
  };

  it("leaves a class named Fact or Slots alone: the slot types own other names", async () => {
    const { result, test } = await compileTtl(`
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
ex:Fact a owl:Class .
ex:f a ex:Fact .
ex:Slot a owl:Class .
ex:s a ex:Slot .
`);
    try {
      expect(result.schema.getType("Fact")).toBeDefined();
      expect(result.schema.getType("Slot")).toBeDefined();
      expect(
        Object.keys(
          (
            result.schema.getType("EntitySlots") as GraphQLObjectType
          ).getFields(),
        ),
      ).toContain("facts");
      expect(result.diagnostics.filter((d) => d.code === "M004")).toEqual([]);
    } finally {
      test.cleanup();
    }
  });

  it("prefixes a class whose local name is a slot type's name", async () => {
    const { result, test } = await compileTtl(`
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
ex:EntityFact a owl:Class .
ex:f a ex:EntityFact .
`);
    try {
      expect(result.schema.getType("ExEntityFact")).toBeDefined();
      expect(
        result.diagnostics
          .filter((d) => d.code === "M004")
          .map((d) => d.message),
      ).toEqual([expect.stringContaining("collides with a reserved name")]);
    } finally {
      test.cleanup();
    }
  });

  it("refuses to compile a graphql:name or a mapping that takes a slot type's name", async () => {
    const ttl = `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix graphql: <${GRAPHQL}> .
ex:Thing a owl:Class .
ex:t a ex:Thing .
`;
    const named = `${ttl}ex:Thing graphql:name "EntitySlots" .\n`;
    const first = await createTestStore({ ttl: named, prefixes: PREFIXES });
    const second = await createTestStore({ ttl, prefixes: PREFIXES });
    try {
      await expect(compile(first.store, {})).rejects.toThrow(/M001/);
      await expect(
        compile(second.store, {
          mappings: { "ex:Thing": { graphqlName: "EntityFact" } },
        }),
      ).rejects.toThrow(/M001/);
    } finally {
      first.cleanup();
      second.cleanup();
    }
  });

  it("takes a rule from the nearest ancestor, and settles a tie by the lesser IRI", async () => {
    const { result, context, test } = await compileTtl(`
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix graphql: <${GRAPHQL}> .
ex:Root a owl:Class ; graphql:statusFrom ex:far .
ex:Zeta a owl:Class ; rdfs:subClassOf ex:Root ; graphql:statusFrom ex:zeta .
ex:Alpha a owl:Class ; rdfs:subClassOf ex:Root ; graphql:statusFrom ex:alpha .
ex:Leaf a owl:Class ; rdfs:subClassOf ex:Zeta , ex:Alpha .
ex:Deep a owl:Class ; rdfs:subClassOf ex:Leaf .
ex:Near a owl:Class ; rdfs:subClassOf ex:Deep ; graphql:statusFrom ex:near .
ex:far a owl:DatatypeProperty ; rdfs:domain ex:Root ; rdfs:range xsd:string .
ex:zeta a owl:DatatypeProperty ; rdfs:domain ex:Root ; rdfs:range xsd:string .
ex:alpha a owl:DatatypeProperty ; rdfs:domain ex:Root ; rdfs:range xsd:string .
ex:near a owl:DatatypeProperty ; rdfs:domain ex:Root ; rdfs:range xsd:string .
ex:deep a ex:Deep ; ex:far "far" ; ex:zeta "zeta" ; ex:alpha "alpha" ; ex:near "near" .
ex:near1 a ex:Near ; ex:far "far" ; ex:zeta "zeta" ; ex:alpha "alpha" ; ex:near "near" .
`);
    try {
      const status = async (id: string) => {
        const answer = await graphql({
          schema: result.schema,
          contextValue: context,
          source: `{ node(id: "${id}") { _meta { slots { status { value } } } } }`,
        });
        expect(answer.errors).toBeUndefined();
        assertData(answer);
        return (answer.data.node as { _meta: { slots: unknown } })._meta.slots;
      };
      // Zeta and Alpha are both two steps up from Deep: Alpha's IRI is lesser.
      expect(await status(`${EX}deep`)).toEqual({ status: { value: "alpha" } });
      // A nearer class's own rule wins over every ancestor's.
      expect(await status(`${EX}near1`)).toEqual({ status: { value: "near" } });
    } finally {
      test.cleanup();
    }
  });
});

describe("the category of a class labelled in several languages", () => {
  it("answers the class's label in the requested language, whatever order the labels were read in", async () => {
    for (const order of [
      `rdfs:label "Station" , "Gare"@fr , "Bahnhof"@de`,
      // An IRI is no label, and is not read as one.
      `rdfs:label ex:notALabel , "Bahnhof"@de , "Gare"@fr , "Station"`,
    ]) {
      const test = await createTestStore({
        ttl: `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:Station a owl:Class ; ${order} .
ex:north a ex:Station .
`,
        prefixes: PREFIXES,
      });
      try {
        const result = await compile(test.store);
        const answer = await graphql({
          schema: result.schema,
          contextValue: result.createContext(test.store),
          source: `{ node(id: "${EX}north") { _meta { slots {
            en: category fr: category(lang: "fr") de: category(lang: "de")
            it: category(lang: "it") nl: category(lang: null)
          } } } }`,
        });
        expect(answer.errors).toBeUndefined();
        expect(answer.data?.node).toEqual({
          _meta: {
            slots: {
              en: "Station",
              fr: "Gare",
              de: "Bahnhof",
              it: "Station",
              nl: "Station",
            },
          },
        });
      } finally {
        test.cleanup();
      }
    }
  });
});

describe("one name for a class in a language", () => {
  it("answers the same in category, in the class's own title and label, and in OntologyClass.label", async () => {
    const test = await createTestStore({
      ttl: `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:Leaf a owl:Class ; rdfs:label "Leaf"@fr , "Leaf-en"@en , "Leaf-plain" .
ex:leaf a ex:Leaf .
`,
      prefixes: PREFIXES,
    });
    try {
      const result = await compile(test.store);
      const answer = await graphql({
        schema: result.schema,
        contextValue: result.createContext(test.store),
        source: `{ node(id: "${EX}leaf") { _meta {
          type { label _meta {
            title fr: title(lang: "fr") de: title(lang: "de")
            ownLabel: label ownLabelFr: label(lang: "fr")
          } }
          slots { category fr: category(lang: "fr") de: category(lang: "de") }
        } } }`,
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.node).toEqual({
        _meta: {
          type: {
            label: "Leaf-en",
            _meta: {
              title: "Leaf-en",
              fr: "Leaf",
              de: "Leaf-plain",
              ownLabel: "Leaf-en",
              ownLabelFr: "Leaf",
            },
          },
          slots: { category: "Leaf-en", fr: "Leaf", de: "Leaf-plain" },
        },
      });
    } finally {
      test.cleanup();
    }
  });
});

describe("a rule naming a property declared only as rdf:Property", () => {
  it("still reads the property, and warns that the ontology declares no OWL property", async () => {
    const test = await createTestStore({
      ttl: `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix graphql: <${GRAPHQL}> .
ex:Gadget a owl:Class ; graphql:statusFrom ex:stage .
ex:stage a rdf:Property .
ex:g a ex:Gadget ; ex:stage "beta" .
`,
      prefixes: PREFIXES,
    });
    try {
      const result = await compile(test.store);
      expect(
        result.diagnostics
          .filter((d) => d.code === "A009")
          .map((d) => d.message),
      ).toEqual([expect.stringContaining("as an OWL property")]);
      const answer = await graphql({
        schema: result.schema,
        contextValue: result.createContext(test.store),
        source: `{ node(id: "${EX}g") { _meta { slots { status { value } } } } }`,
      });
      expect(answer.data?.node).toEqual({
        _meta: { slots: { status: { value: "beta" } } },
      });
    } finally {
      test.cleanup();
    }
  });
});

describe("the per-request label and the extracted one agree in English", () => {
  it("picks English, then untagged, then the least by tag and value, as the extraction does", async () => {
    const classes: Record<string, string> = {
      English: `"Anglais"@fr , "English"@en , "Plain"`,
      Plain: `"Anglais"@fr , "Plain"`,
      Least: `"Zeta"@fr , "Beta"@de , "Alpha"@fr`,
    };
    const test = await createTestStore({
      ttl: `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
${Object.entries(classes)
  .map(
    ([name, labels]) =>
      `ex:${name} a owl:Class ; rdfs:label ${labels} .\nex:i${name} a ex:${name} .`,
  )
  .join("\n")}
`,
      prefixes: PREFIXES,
    });
    try {
      const result = await compile(test.store);
      for (const name of Object.keys(classes)) {
        const extracted = result.mapped.ir.classes.get(
          `${EX}${name}`,
        )?.assertedLabel;
        const answer = await graphql({
          schema: result.schema,
          contextValue: result.createContext(test.store),
          source: `{ node(id: "${EX}i${name}") { _meta {
            type { label _meta { title } } slots { category }
          } } }`,
        });
        expect(answer.data?.node, name).toEqual({
          _meta: {
            type: { label: extracted, _meta: { title: extracted } },
            slots: { category: extracted },
          },
        });
      }
      expect(result.mapped.ir.classes.get(`${EX}Least`)?.assertedLabel).toBe(
        "Beta",
      );
    } finally {
      test.cleanup();
    }
  });
});

describe("a class's labels, read from the store", () => {
  const CLASSES = Array.from({ length: 10 }, (_, index) => `C${index}`);
  const ttl = `
@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
${CLASSES.map((name) => `ex:${name} a owl:Class ; rdfs:label "${name} label" .\nex:i${name} a ex:${name} .`).join("\n")}
ex:Blank a owl:Class ; rdfs:label ""@en , "   "@fr .
ex:iBlank a ex:Blank .
ex:Spaced a owl:Class ; rdfs:label ""@en , "Spaced class" .
ex:iSpaced a ex:Spaced .
ex:Unlabelled a owl:Class .
ex:iUnlabelled a ex:Unlabelled .
`;
  const NAMES = `_meta { type { label _meta { title } } slots { category } }`;

  it("reads every class of a request in one query", async () => {
    const test = await createTestStore({ ttl, prefixes: PREFIXES });
    try {
      const result = await compile(test.store);
      const labelQueries: string[] = [];
      const counting = new Proxy(test.store, {
        get: (target, key, receiver) =>
          key === "query"
            ? (query: string) => {
                if (query.includes("VALUES ?class")) {
                  labelQueries.push(query);
                }
                return target.query(query as never);
              }
            : Reflect.get(target, key, receiver),
      });
      const answer = await graphql({
        schema: result.schema,
        contextValue: result.createContext(counting),
        source: `{ ${CLASSES.map(
          (name) => `${name}: node(id: "${EX}i${name}") { ${NAMES} }`,
        ).join(" ")} }`,
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.C7).toEqual({
        _meta: {
          type: { label: "C7 label", _meta: { title: "C7 label" } },
          slots: { category: "C7 label" },
        },
      });
      expect(labelQueries).toHaveLength(1);
    } finally {
      test.cleanup();
    }
  });

  it("skips empty and whitespace-only labels, falling to the next, then the local name", async () => {
    const test = await createTestStore({ ttl, prefixes: PREFIXES });
    try {
      const result = await compile(test.store);
      const answer = await graphql({
        schema: result.schema,
        contextValue: result.createContext(test.store),
        source: `{ blank: node(id: "${EX}iBlank") { ${NAMES} }
                   spaced: node(id: "${EX}iSpaced") { ${NAMES} } }`,
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data).toEqual({
        blank: {
          _meta: {
            type: { label: "Blank", _meta: { title: "Blank" } },
            slots: { category: "Blank" },
          },
        },
        spaced: {
          _meta: {
            type: { label: "Spaced class", _meta: { title: "Spaced class" } },
            slots: { category: "Spaced class" },
          },
        },
      });
    } finally {
      test.cleanup();
    }
  });

  it("answers the extracted label, with no error, when the label query fails, and asks again", async () => {
    const test = await createTestStore({ ttl, prefixes: PREFIXES });
    try {
      const result = await compile(test.store);
      let failing = true;
      let attempts = 0;
      const flaky = new Proxy(test.store, {
        get: (target, key, receiver) =>
          key === "query"
            ? (query: string) => {
                if (query.includes("VALUES ?class")) {
                  attempts += 1;
                  if (failing) {
                    return Promise.reject(new Error("store unavailable"));
                  }
                }
                return target.query(query as never);
              }
            : Reflect.get(target, key, receiver),
      });
      const contextValue = result.createContext(flaky);
      const source = `{ node(id: "${EX}iC3") { _meta {
        title
        type { label _meta { title label } }
        slots { category }
      } }
        blank: node(id: "${EX}iBlank") { _meta { slots { category } } }
        unlabelled: node(id: "${EX}iUnlabelled") { _meta { slots { category } } } }`;
      const failed = await graphql({
        schema: result.schema,
        contextValue,
        source,
      });
      expect(failed.errors).toBeUndefined();
      // An extracted label that is blank, or none, falls to the local name.
      expect(failed.data?.blank).toEqual({
        _meta: { slots: { category: "Blank" } },
      });
      expect(failed.data?.unlabelled).toEqual({
        _meta: { slots: { category: "Unlabelled" } },
      });
      expect(failed.data?.node).toEqual({
        _meta: {
          title: "iC3",
          type: {
            label: "C3 label",
            _meta: { title: "C3 label", label: "C3 label" },
          },
          slots: { category: "C3 label" },
        },
      });
      // The failure was not kept: the next request on this context asks again.
      failing = false;
      const before = attempts;
      await graphql({ schema: result.schema, contextValue, source });
      expect(attempts).toBeGreaterThan(before);
    } finally {
      test.cleanup();
    }
  });
});

describe("a store that never resolves", () => {
  it("still answers the TBox's structure", async () => {
    const test = await createTestStore({ ttl: SLOTS_TTL, prefixes: PREFIXES });
    try {
      const result = await compile(test.store);
      const answer = await graphql({
        schema: result.schema,
        contextValue: result.createContext(new Promise<never>(() => {})),
        source: `{ ontologyClass(uri: "ex:Block") {
          uri isAbstract instanceCount superclass { uri }
          properties { edges { node { name property { label } } } }
        } }`,
      });
      expect(answer.errors).toBeUndefined();
      expect(answer.data?.ontologyClass).toMatchObject({
        uri: `${EX}Block`,
        isAbstract: false,
      });
    } finally {
      test.cleanup();
    }
  });

  it.each([
    "label",
    "_meta { curie }",
    "_meta { definition }",
    "_meta { type { uri } }",
    "_meta { fields { name } }",
    "instances(first: 1) { edges { node { uri } } }",
  ])("leaves a class's `%s` waiting", async (selection) => {
    const test = await createTestStore({ ttl: SLOTS_TTL, prefixes: PREFIXES });
    try {
      const result = await compile(test.store);
      const answer = graphql({
        schema: result.schema,
        contextValue: result.createContext(new Promise<never>(() => {})),
        source: `{ ontologyClass(uri: "ex:Block") { ${selection} } }`,
      });
      const raced = await Promise.race([
        answer,
        new Promise((resolve) => setTimeout(() => resolve("waiting"), 50)),
      ]);
      expect(raced).toBe("waiting");
    } finally {
      test.cleanup();
    }
  });
});
