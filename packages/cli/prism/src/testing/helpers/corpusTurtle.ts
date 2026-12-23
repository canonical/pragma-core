/**
 * Test helper: the contract's conformance corpus written as Turtle, so it
 * can be loaded as a package and served the way any project is.
 *
 * The contract ships the corpus as data (classes with their rules, the
 * properties, the nodes); each provider loads it in its own form, and a
 * package of Turtle files is this command line's form.
 */

import type {
  ConformanceCorpus,
  ConformanceValue,
} from "@canonical/prism-contract/testing";

const GRAPHQL = "https://pragma.canonical.com/graphql#";
const XSD = "http://www.w3.org/2001/XMLSchema#";

const literal = (value: string, lang = ""): string =>
  `${JSON.stringify(value)}${lang === "" ? "" : `@${lang}`}`;

const object = (value: ConformanceValue): string =>
  "iri" in value
    ? `<${value.iri}>`
    : value.datatype === "integer"
      ? `"${value.literal}"^^<${XSD}integer>`
      : literal(value.literal, value.lang);

/** The corpus as one Turtle document. */
export const corpusToTurtle = (corpus: ConformanceCorpus): string => {
  const root = corpus.classes.find((cls) => cls.superclasses.length === 0);
  const lines = [
    "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
    "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
    `<${corpus.namespace}> <${GRAPHQL}prefix> "${corpus.prefix}" .`,
  ];
  for (const cls of corpus.classes) {
    lines.push(`<${cls.iri}> a owl:Class .`);
    for (const [lang, label] of Object.entries(cls.labels)) {
      lines.push(`<${cls.iri}> rdfs:label ${literal(label, lang)} .`);
    }
    for (const superclass of cls.superclasses) {
      lines.push(`<${cls.iri}> rdfs:subClassOf <${superclass}> .`);
    }
    for (const [rule, property] of Object.entries(cls.rules)) {
      lines.push(`<${cls.iri}> <${GRAPHQL}${rule}> <${property}> .`);
    }
  }
  for (const property of corpus.properties) {
    const kind =
      property.range === "node" ? "owl:ObjectProperty" : "owl:DatatypeProperty";
    const range =
      property.range === "node"
        ? `<${root?.iri}>`
        : `<${XSD}${property.range}>`;
    lines.push(
      `<${property.iri}> a ${kind} ; rdfs:domain <${root?.iri}> ; rdfs:range ${range} .`,
      property.singular
        ? `<${property.iri}> a owl:FunctionalProperty .`
        : `<${property.iri}> <${GRAPHQL}singular> false .`,
    );
  }
  for (const node of corpus.nodes) {
    lines.push(`<${node.iri}> a <${node.type}> .`);
    for (const [predicate, values] of Object.entries(node.values)) {
      for (const value of values) {
        lines.push(`<${node.iri}> <${predicate}> ${object(value)} .`);
      }
    }
  }
  return lines.join("\n");
};
