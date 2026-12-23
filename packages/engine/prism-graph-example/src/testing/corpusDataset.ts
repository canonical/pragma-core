/**
 * The conformance corpus as this provider's dataset: the classes with their
 * rules, every property declared on the root class, and the nodes with their
 * values.
 *
 * Test infrastructure: excluded from the build and from coverage.
 */

import type {
  ConformanceCorpus,
  ConformanceValue,
} from "@canonical/prism-contract/testing";
import {
  RDFS_COMMENT,
  RDFS_LABEL,
  SKOS_DEFINITION,
} from "../lib/provider/constants.js";
import type {
  ExampleDataset,
  ExampleValue,
  LangMap,
} from "../lib/provider/index.js";

const RANGES = { string: "String", integer: "Int" } as const;

const toValue = (value: ConformanceValue): ExampleValue =>
  "iri" in value
    ? { ref: value.iri }
    : value.datatype === "integer"
      ? Number(value.literal)
      : value.lang === undefined
        ? value.literal
        : { text: value.literal, lang: value.lang };

const toLangMap = (
  values: readonly ConformanceValue[] | undefined,
): LangMap | undefined =>
  values === undefined
    ? undefined
    : Object.fromEntries(
        values.flatMap((value) =>
          "literal" in value ? [[value.lang ?? "", value.literal]] : [],
        ),
      );

export const corpusToDataset = (corpus: ConformanceCorpus): ExampleDataset => {
  const root = corpus.classes.find((cls) => cls.superclasses.length === 0);
  return {
    ontologies: [{ prefix: corpus.prefix, namespace: corpus.namespace }],
    classes: corpus.classes.map((cls) => ({
      uri: cls.iri,
      labels: cls.labels,
      superclasses: cls.superclasses,
      isAbstract: false,
      rules: cls.rules,
      properties:
        cls === root
          ? corpus.properties.map((property) => ({
              property: property.iri,
              required: false,
              singular: property.singular,
            }))
          : [],
    })),
    properties: corpus.properties.map((property) => ({
      uri: property.iri,
      domain: root?.iri,
      range:
        property.range === "node"
          ? `${corpus.prefix}:Thing`
          : RANGES[property.range],
      kind: property.range === "node" ? "OBJECT" : "DATATYPE",
      functional: property.singular,
    })),
    entities: corpus.nodes.map((node) => {
      const {
        [RDFS_LABEL]: labels,
        [RDFS_COMMENT]: comments,
        [SKOS_DEFINITION]: definitions,
        ...values
      } = node.values;
      return {
        uri: node.iri,
        type: node.type,
        typename: "Thing" as const,
        labels: toLangMap(labels),
        comments: toLangMap(comments),
        definitions: toLangMap(definitions),
        values: Object.fromEntries(
          Object.entries(values).map(([predicate, list]) => [
            predicate,
            list.map(toValue),
          ]),
        ),
      };
    }),
  };
};
