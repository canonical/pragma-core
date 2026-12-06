/**
 * The conformance corpus: a small graph, and the slots every provider must
 * answer identically for each of its nodes. Data, not logic.
 *
 * The required part pins the contract's rules: the label tiers (`rdfs:label`,
 * `skos:prefLabel`), the description tiers, languages, a class named alike in
 * `category` and in its own title, the nearest-ancestor rule and its IRI
 * tie-break, a subclass rule that yields nothing falling back to the default,
 * a node that names itself, a reference that names nothing, multi-valued
 * properties and lexical order among string literals. The optional part pins
 * what a provider convenience adds, for a provider that implements it.
 */

import type {
  ConformanceCorpus,
  ConformanceFact,
  ConformanceValue,
} from "./types.js";

const NS = "https://corpus.example/onto#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";
const DCTERMS = "http://purl.org/dc/terms/";
const OWL = "http://www.w3.org/2002/07/owl#";

const c = (local: string): string => `${NS}${local}`;
const text = (literal: string, lang?: string): ConformanceValue =>
  lang === undefined ? { literal } : { literal, lang };
const integer = (literal: string): ConformanceValue => ({
  literal,
  datatype: "integer",
});
const ref = (local: string): ConformanceValue => ({ iri: c(local) });

/** A fact whose value reads the same in every language. */
const fact = (
  property: string,
  value: string,
  node: string | null = null,
): ConformanceFact => ({ property, value, valueFr: value, node });

export const CONFORMANCE_CORPUS: ConformanceCorpus = {
  namespace: NS,
  prefix: "corpus",
  classes: [
    {
      iri: c("Thing"),
      // English, French and untagged: the class answers each language with
      // its own label, in category and in its own title alike.
      labels: { fr: "Chose", en: "Thing", "": "Thing (untagged)" },
      superclasses: [],
      rules: { statusFrom: c("state"), locationFrom: c("place") },
    },
    {
      iri: c("Left"),
      labels: { "": "Left" },
      superclasses: [c("Thing")],
      rules: { parentFrom: c("leftParent") },
    },
    {
      iri: c("Right"),
      labels: { "": "Right" },
      superclasses: [c("Thing")],
      rules: { parentFrom: c("rightParent") },
    },
    {
      // Right is listed first; Left wins the tie at the same distance, by IRI.
      iri: c("Both"),
      labels: { "": "Both" },
      superclasses: [c("Right"), c("Left")],
      rules: {},
    },
    {
      // Its own rules name properties its node lacks: the slots fall back to
      // their defaults, never to Thing's rules.
      iri: c("Overrider"),
      labels: { "": "Overrider" },
      superclasses: [c("Thing")],
      rules: { statusFrom: c("ownState"), parentFrom: c("ownParent") },
    },
    {
      // An empty and a blank label are no labels: the untagged one names it.
      iri: c("Blank"),
      labels: { en: "", fr: "   ", "": "Blank class" },
      superclasses: [c("Thing")],
      rules: {},
    },
    {
      iri: c("Ruled"),
      labels: { "": "Ruled" },
      superclasses: [c("Thing")],
      rules: {
        titleFrom: c("title"),
        commentFrom: c("note"),
        versionFrom: c("count"),
      },
    },
  ],
  properties: [
    { iri: c("state"), range: "string", singular: true },
    { iri: c("place"), range: "node", singular: true },
    { iri: c("count"), range: "integer", singular: true },
    { iri: c("note"), range: "string", singular: true },
    { iri: c("tags"), range: "string", singular: false },
    { iri: c("leftParent"), range: "node", singular: true },
    { iri: c("rightParent"), range: "node", singular: true },
    { iri: c("ownState"), range: "string", singular: true },
    { iri: c("ownParent"), range: "node", singular: true },
    { iri: c("name"), range: "string", singular: true },
    { iri: c("title"), range: "string", singular: true },
    { iri: c("summary"), range: "string", singular: true },
    { iri: c("description"), range: "string", singular: true },
  ],
  nodes: [
    {
      iri: c("a"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("A"), text("Ah", "fr")],
        [c("state")]: [text("on")],
        [c("place")]: [ref("b")],
        [c("count")]: [integer("10")],
        [c("note")]: [text("hello"), text("bonjour", "fr")],
        [c("tags")]: [text("x"), text("y")],
      },
    },
    {
      iri: c("b"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("B")],
        [c("state")]: [text("9"), text("10"), text("11")],
        [`${SKOS}broader`]: [ref("b")],
        [`${DCTERMS}isPartOf`]: [ref("a")],
      },
    },
    {
      iri: c("both"),
      type: c("Both"),
      values: {
        [`${RDFS}label`]: [text("Both one")],
        [c("leftParent")]: [ref("a")],
        [c("rightParent")]: [ref("b")],
      },
    },
    {
      iri: c("over"),
      type: c("Overrider"),
      values: {
        [`${RDFS}label`]: [text("Over")],
        [c("state")]: [text("on")],
        [`${SKOS}broader`]: [ref("a")],
      },
    },
    {
      iri: c("named"),
      type: c("Thing"),
      values: {
        [c("name")]: [text("By name")],
        [c("summary")]: [text("A summary")],
        [c("description")]: [text("A description")],
      },
    },
    {
      iri: c("titled"),
      type: c("Thing"),
      values: { [c("title")]: [text("By title")] },
    },
    {
      iri: c("pref"),
      type: c("Thing"),
      values: { [`${SKOS}prefLabel`]: [text("Preferred")] },
    },
    {
      iri: c("dangling"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Dangling")],
        [c("place")]: [ref("nowhere")],
      },
    },
    {
      iri: c("versioned"),
      type: c("Thing"),
      values: {
        [`${OWL}versionInfo`]: [text("2")],
        [`${DCTERMS}description`]: [text("Described")],
      },
    },
    {
      iri: c("defined"),
      type: c("Thing"),
      values: {
        [`${SKOS}definition`]: [text("Defined")],
        [`${DCTERMS}description`]: [text("Not this")],
      },
    },
    {
      iri: c("ruled"),
      type: c("Ruled"),
      values: {
        [`${RDFS}label`]: [text("Ignored")],
        [c("title")]: [text("Ruled title")],
        [c("note")]: [text("Ruled note"), text("Note en français", "fr")],
        [c("count")]: [integer("7")],
      },
    },
    {
      // Four candidate facts: which three stay depends on the provider's
      // field order.
      iri: c("many"),
      type: c("Blank"),
      values: {
        [`${RDFS}label`]: [text("Many")],
        [c("state")]: [text("s")],
        [c("count")]: [integer("1")],
        [c("note")]: [text("n")],
        [c("ownState")]: [text("o")],
      },
    },
  ],
  required: {
    [c("a")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "A",
      labelFr: "Ah",
      category: "Thing",
      categoryFr: "Chose",
      description: null,
      descriptionFr: null,
      // tags is multi-valued: never a fact.
      facts: [
        fact(c("count"), "10"),
        { property: c("note"), value: "hello", valueFr: "bonjour", node: null },
        fact(c("state"), "on"),
      ],
      location: fact(c("place"), c("b"), c("b")),
      parent: null,
      status: fact(c("state"), "on"),
      version: null,
    },
    [c("b")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "B",
      labelFr: "B",
      category: "Thing",
      categoryFr: "Chose",
      description: null,
      descriptionFr: null,
      // The least by lexical form: "10" before "9".
      facts: [fact(c("state"), "10")],
      location: null,
      // skos:broader names the node itself and is skipped.
      parent: fact(`${DCTERMS}isPartOf`, c("a"), c("a")),
      status: fact(c("state"), "10"),
      version: null,
    },
    [c("both")]: {
      classTitle: "Both",
      classTitleFr: "Both",
      classLabel: "Both",
      classLabelFr: "Both",
      label: "Both one",
      labelFr: "Both one",
      category: "Both",
      categoryFr: "Both",
      description: null,
      descriptionFr: null,
      facts: [],
      location: null,
      parent: fact(c("leftParent"), c("a"), c("a")),
      status: null,
      version: null,
    },
    [c("over")]: {
      classTitle: "Overrider",
      classTitleFr: "Overrider",
      classLabel: "Overrider",
      classLabelFr: "Overrider",
      label: "Over",
      labelFr: "Over",
      category: "Overrider",
      categoryFr: "Overrider",
      description: null,
      descriptionFr: null,
      facts: [fact(c("state"), "on")],
      location: null,
      parent: fact(`${SKOS}broader`, c("a"), c("a")),
      // Its own status rule yields nothing and status has no default: null,
      // although the ancestor's rule would have answered.
      status: null,
      version: null,
    },
    [c("pref")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "Preferred",
      labelFr: "Preferred",
      category: "Thing",
      categoryFr: "Chose",
      description: null,
      descriptionFr: null,
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    },
    [c("dangling")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "Dangling",
      labelFr: "Dangling",
      category: "Thing",
      categoryFr: "Chose",
      description: null,
      descriptionFr: null,
      facts: [],
      // Its place names nothing: no location rather than a dangling one.
      location: null,
      parent: null,
      status: null,
      version: null,
    },
    [c("versioned")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "versioned",
      labelFr: "versioned",
      category: "Thing",
      categoryFr: "Chose",
      description: "Described",
      descriptionFr: "Described",
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: fact(`${OWL}versionInfo`, "2"),
    },
    [c("defined")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "defined",
      labelFr: "defined",
      category: "Thing",
      categoryFr: "Chose",
      description: "Defined",
      descriptionFr: "Defined",
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    },
    [c("ruled")]: {
      classTitle: "Ruled",
      classTitleFr: "Ruled",
      classLabel: "Ruled",
      classLabelFr: "Ruled",
      label: "Ruled title",
      labelFr: "Ruled title",
      category: "Ruled",
      categoryFr: "Ruled",
      description: "Ruled note",
      descriptionFr: "Note en français",
      facts: [fact(c("count"), "7")],
      location: null,
      parent: null,
      status: null,
      version: fact(c("count"), "7"),
    },
    [c("many")]: {
      classTitle: "Blank class",
      classTitleFr: "Blank class",
      classLabel: "Blank class",
      classLabelFr: "Blank class",
      label: "Many",
      labelFr: "Many",
      category: "Blank class",
      categoryFr: "Blank class",
      description: null,
      descriptionFr: null,
      // Every candidate: the check orders them by the provider's fields and
      // keeps the first three.
      facts: [
        fact(c("state"), "s"),
        fact(c("count"), "1"),
        fact(c("note"), "n"),
        fact(c("ownState"), "o"),
      ],
      location: null,
      parent: null,
      status: fact(c("state"), "s"),
      version: null,
    },
  },
  optional: {
    localNameTiers: {
      [c("named")]: {
        classTitle: "Thing",
        classTitleFr: "Chose",
        classLabel: "Thing",
        classLabelFr: "Chose",
        label: "By name",
        labelFr: "By name",
        category: "Thing",
        categoryFr: "Chose",
        description: "A summary",
        descriptionFr: "A summary",
        facts: [fact(c("description"), "A description")],
        location: null,
        parent: null,
        status: null,
        version: null,
      },
      [c("titled")]: {
        classTitle: "Thing",
        classTitleFr: "Chose",
        classLabel: "Thing",
        classLabelFr: "Chose",
        label: "By title",
        labelFr: "By title",
        category: "Thing",
        categoryFr: "Chose",
        description: null,
        descriptionFr: null,
        facts: [],
        location: null,
        parent: null,
        status: null,
        version: null,
      },
    },
  },
};
