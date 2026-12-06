// =============================================================================
// Slots by hand: every node of the metro network answers the same eight
// questions, from the rules its classes state and from the defaults where
// they state none — and a class added to the dataset gets every slot with no
// code change.
// =============================================================================

import { graphql } from "graphql";
import { describe, expect, it } from "vitest";
import {
  BARE_ENTITY_URI,
  createExampleProvider,
  type ExampleDataset,
  exampleDataset,
  GEO_NAMESPACE,
  METRO_NAMESPACE,
  MULTILINGUAL_ENTITY_URI,
  NETWORK_URI,
  SECOND_NAMESPACE_ENTITY_URI,
} from "../../lib/provider/index.js";

/** Every slot, with every field of every fact. */
const SLOTS_SELECTION = `slots {
  label
  category
  description { text }
  facts { name value node { uri } }
  location { name value node { uri } }
  parent { name value node { uri } }
  status { name value node { uri } }
  version { name value node { uri } }
}`;

const SLOTS_OF = `query Slots($id: ID!) { node(id: $id) { _meta { ${SLOTS_SELECTION} } } }`;

/** The slots a provider over `dataset` serves for one node, failing on any error. */
const slotsOf = async (
  id: string,
  dataset: ExampleDataset = exampleDataset,
): Promise<unknown> => {
  const { schema, rootValue } = createExampleProvider(dataset);
  const result = await graphql({
    schema,
    source: SLOTS_OF,
    rootValue,
    variableValues: { id },
  });
  expect(result.errors, id).toBeUndefined();
  return (result.data?.node as { _meta: { slots: unknown } } | null)?._meta
    .slots;
};

const node = (uri: string) => ({ uri });

describe("every entity answers every slot", () => {
  it.each(exampleDataset.entities.map((entity) => entity.uri))(
    "%s",
    async (uri) => {
      expect(await slotsOf(uri)).toMatchObject({
        label: expect.any(String),
        category: expect.any(String),
        facts: expect.any(Array),
      });
    },
  );
});

describe("the slots, as the network's rules and the defaults give them", () => {
  it("places a station in its zone through the rule its root class states", async () => {
    expect(await slotsOf(MULTILINGUAL_ENTITY_URI)).toEqual({
      label: "Northgate",
      category: "Station",
      description: { text: "The northern terminus." },
      facts: [{ name: "platformCount", value: "4", node: null }],
      location: {
        name: "inZone",
        value: SECOND_NAMESPACE_ENTITY_URI,
        node: node(SECOND_NAMESPACE_ENTITY_URI),
      },
      parent: null,
      status: null,
      version: null,
    });
  });

  it("inherits the rule two levels down, and lists facts in its fields' order", async () => {
    const exchange = `${METRO_NAMESPACE}central-exchange`;
    expect(await slotsOf(exchange)).toMatchObject({
      category: "Interchange",
      facts: [
        { name: "transferMinutes", value: "4" },
        { name: "platformCount", value: "8" },
      ],
      location: { name: "inZone", node: node(`${GEO_NAMESPACE}central-zone`) },
    });
  });

  it("gives a line its network, its status and its timetable from three rules", async () => {
    expect(await slotsOf(`${METRO_NAMESPACE}north-line`)).toEqual({
      label: "North Line",
      category: "Line",
      description: { text: "Northgate to Marsh End, via the old cutting." },
      facts: [
        { name: "serviceStatus", value: "running", node: null },
        { name: "timetable", value: "2026-12", node: null },
      ],
      location: null,
      parent: { name: "network", value: NETWORK_URI, node: node(NETWORK_URI) },
      status: { name: "serviceStatus", value: "running", node: null },
      version: { name: "timetable", value: "2026-12", node: null },
    });
  });

  it("reads a zone's version from owl:versionInfo, with no rule", async () => {
    expect(await slotsOf(SECOND_NAMESPACE_ENTITY_URI)).toMatchObject({
      category: "Fare zone",
      version: { name: "versionInfo", value: "2026", node: null },
    });
  });

  it("answers every slot of a class with no GraphQL type of its own", async () => {
    expect(await slotsOf(NETWORK_URI)).toEqual({
      label: "City Metro",
      category: "Network",
      description: null,
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    });
  });

  it("titles a node that asserts nothing from its IRI, and leaves the rest empty", async () => {
    expect(await slotsOf(BARE_ENTITY_URI)).toEqual({
      label: "ghost",
      category: "Station",
      description: null,
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    });
  });
});

describe("a class added to the network gets every slot with no code change", () => {
  // A depot: a new class, two new properties, rules for some slots and
  // standard vocabulary for the others, added as data and nothing else. Its
  // network reference names a node; its depot reference names nothing, and
  // is skipped.
  const DEPOT = `${METRO_NAMESPACE}Depot`;
  const CAPACITY = `${METRO_NAMESPACE}capacity`;
  const STAGE = `${METRO_NAMESPACE}stage`;
  const NORTH_DEPOT = `${METRO_NAMESPACE}north-depot`;

  const dataset = {
    ...exampleDataset,
    classes: [
      ...exampleDataset.classes,
      {
        uri: DEPOT,
        labels: { "": "Depot" },
        isAbstract: false,
        properties: [
          { property: CAPACITY, required: false, singular: true },
          { property: STAGE, required: false, singular: true },
        ],
        rules: {
          locationFrom: `${GEO_NAMESPACE}inZone`,
          statusFrom: STAGE,
        },
      },
    ],
    properties: [
      ...exampleDataset.properties,
      {
        uri: CAPACITY,
        range: "Int",
        kind: "DATATYPE" as const,
        functional: true,
      },
      {
        uri: STAGE,
        range: "String",
        kind: "DATATYPE" as const,
        functional: true,
      },
    ],
    entities: [
      ...exampleDataset.entities,
      {
        uri: NORTH_DEPOT,
        type: DEPOT,
        typename: "Thing" as const,
        labels: { "": "North Depot" },
        values: {
          "http://purl.org/dc/terms/description": [
            "Where the North Line sleeps.",
          ],
          [CAPACITY]: [24],
          [STAGE]: ["open"],
          [`${GEO_NAMESPACE}inZone`]: [{ ref: SECOND_NAMESPACE_ENTITY_URI }],
          // The first reference, in code-point order, names nothing.
          "http://purl.org/dc/terms/isPartOf": [
            { ref: NETWORK_URI },
            { ref: `${METRO_NAMESPACE}a-depot-long-gone` },
          ],
          "http://www.w3.org/2002/07/owl#versionInfo": ["3"],
        },
      },
    ],
  };

  const expected = {
    label: "North Depot",
    category: "Depot",
    description: { text: "Where the North Line sleeps." },
    facts: [
      { name: "capacity", value: "24", node: null },
      { name: "stage", value: "open", node: null },
    ],
    location: {
      name: "inZone",
      value: SECOND_NAMESPACE_ENTITY_URI,
      node: node(SECOND_NAMESPACE_ENTITY_URI),
    },
    parent: { name: "isPartOf", value: NETWORK_URI, node: node(NETWORK_URI) },
    status: { name: "stage", value: "open", node: null },
    version: { name: "versionInfo", value: "3", node: null },
  };

  it("from a dataset record", async () => {
    expect(await slotsOf(NORTH_DEPOT, dataset)).toEqual(expected);
  });
});
