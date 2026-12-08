/**
 * The conformance corpus: a small graph, and the slots every provider must
 * answer identically for each of its nodes. Data, not logic.
 *
 * The required part pins the contract's rules: the label tiers (`rdfs:label`,
 * `skos:prefLabel`), the description tiers, languages, a class named alike in
 * `category` and in its own title, the nearest-ancestor rule and its IRI
 * tie-break, a subclass rule that yields nothing falling back to the default,
 * a node that names itself, a reference that names nothing, multi-valued
 * properties and lexical order among string literals; the things a text
 * links to; the order of superclasses and subclasses; and search, its order
 * and its paging. The optional part pins what a provider convenience adds,
 * for a provider that implements it.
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

/**
 * More things than one page holds, labelled "Item 000" to "Item 100", so a
 * search for "item" pins the default page, the largest page and the last.
 */
const ITEMS = Array.from({ length: 101 }, (_, index) =>
  String(index).padStart(3, "0"),
);

/**
 * A text with one link of each form, to things, to a class, to nothing of the
 * graph, to the web and with a broken escape, and one link twice; then what
 * only looks like a link: a target with no bracketed text, links in code
 * spans, and an escaped bracket; then link text with balanced brackets and a
 * target with escaped parentheses.
 */
const LINKER_TEXT = [
  `See [a](${NS}a), [b](corpus:b), [a again](<${NS}a>),`,
  `![both](${encodeURIComponent(`${NS}both`)}), [Left](corpus:Left),`,
  `[nothing](${NS}nowhere), [broken](%E0%A4%A), [web](https://example.org/)`,
  "and <corpus:over>. Not links: a target alone ](corpus:pref), code",
  "`[code](corpus:dangling)` and ``<corpus:many>``, and an escaped",
  "\\[bracket](corpus:ruled). Links with brackets in their text,",
  "[[d]](corpus:defined) and [a [b] c](corpus:versioned), and a target with",
  `escaped parentheses, [p](${NS}paren\\(x\\)). Not links either: a target`,
  "followed by more, [a](corpus:pref b), a bracketed target with no closing",
  "parenthesis, [a](<corpus:ruled>, which leaves an autolink, a target with",
  "an unclosed parenthesis,",
  "[a](corpus:(pref ), a link in a link's text, of which only the inner",
  "counts, [outer [inner](corpus:b) text](corpus:many), and a link's text",
  "across a blank line, [one\n\ntwo](corpus:dangling). Last, a link that",
  "never closes: [a](corpus:pref",
].join(" ");

/**
 * A text whose one link straddles the 100,000th code unit: read up to there,
 * its target would be `corpus:a`, a thing; whole, it is `corpus:abc`,
 * nothing. A link the read limit cuts is no link.
 */
const CAPPED_TEXT = `${"x".repeat(100_000 - "[a](corpus:a".length)}[a](corpus:abc)`;

/** A text whose only link to a thing comes after 100 other links. */
const CROWDED_TEXT = [
  ...Array.from(
    { length: 100 },
    (_, index) => `[${index}](https://example.org/${index})`,
  ),
  "[a](corpus:a)",
].join(" ");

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
    {
      // Listed farther first: its superclasses come nearest first, and at one
      // distance by IRI.
      iri: c("Deep"),
      labels: { "": "Deep" },
      superclasses: [c("Overrider"), c("Both")],
      rules: {},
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
    {
      iri: c("linker"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Linker")],
        [`${RDFS}comment`]: [text(LINKER_TEXT)],
      },
    },
    {
      iri: c("crowded"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Crowded")],
        [`${RDFS}comment`]: [text(CROWDED_TEXT)],
      },
    },
    {
      iri: c("capped"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Capped")],
        [`${RDFS}comment`]: [text(CAPPED_TEXT)],
      },
    },
    // Search ranks these: an equal label, labels that start with the text,
    // labels that contain it (two alike, so their IRIs decide), and a
    // description that contains it.
    {
      iri: c("rankA"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Ranked", "en"), text("Classé", "fr")],
      },
    },
    {
      iri: c("rankB"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Ranked Two")] },
    },
    {
      iri: c("rankC"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("ranked alpha")] },
    },
    {
      iri: c("rankE"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Unranked")] },
    },
    {
      iri: c("rankD"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Unranked")] },
    },
    {
      iri: c("rankF"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Zed")],
        [`${RDFS}comment`]: [text("Ranked by its description")],
      },
    },
    // Its label sorts before every other match, yet only its description
    // matches: it ranks after every label match.
    {
      iri: c("rankG"),
      type: c("Thing"),
      values: {
        [`${RDFS}label`]: [text("Aardvark")],
        [`${RDFS}comment`]: [text("Ranked last, by its description")],
      },
    },
    // Its label contains the text and sorts before the labels that start
    // with it: it ranks after them.
    {
      iri: c("rankH"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("A ranked label")] },
    },
    // Labelled alike but for a character past U+FFFF and one below it: in
    // code-point order the one below comes first, in code-unit order last.
    {
      iri: c("astralA"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Astral \u{1F600}")] },
    },
    {
      iri: c("astralB"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Astral \u{FF5E}")] },
    },
    // No label and an IRI that ends in a separator: its label is the whole
    // IRI, and search finds it by that.
    { iri: c("dir/"), type: c("Thing"), values: {} },
    // A thing a link names through escaped parentheses.
    {
      iri: c("paren(x)"),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text("Parenthesised")] },
    },
    // Asserted with two equally specific classes, in both orders: served as
    // Overrider, the lesser IRI, so its label is its rdfs:label, never the
    // title Ruled would read.
    ...[
      ["tiedTypesA", [c("Ruled"), c("Overrider")]],
      ["tiedTypesB", [c("Overrider"), c("Ruled")]],
    ].map(([local, types]) => ({
      iri: c(local as string),
      type: c("Overrider"),
      types: types as string[],
      values: {
        [c("title")]: [text("Yankee")],
        [`${RDFS}label`]: [text("Bravo two")],
      },
    })),
    // Asserted with two classes, in both orders: served as Ruled, the more
    // specific, so its label is its title, never its rdfs:label.
    ...[
      ["twoTypesA", [c("Ruled"), c("Thing")]],
      ["twoTypesB", [c("Thing"), c("Ruled")]],
    ].map(([local, types]) => ({
      iri: c(local as string),
      type: c("Ruled"),
      types: types as string[],
      values: {
        [c("title")]: [text("Zulu")],
        [`${RDFS}label`]: [text("Alpha two")],
      },
    })),
    ...ITEMS.map((item) => ({
      iri: c(`item${item}`),
      type: c("Thing"),
      values: { [`${RDFS}label`]: [text(`Item ${item}`)] },
    })),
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
      mentions: [],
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
    [c("linker")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "Linker",
      labelFr: "Linker",
      category: "Thing",
      categoryFr: "Chose",
      description: LINKER_TEXT,
      descriptionFr: LINKER_TEXT,
      // In the order of the first link to each, once each: the class too, and
      // the percent-encoded target; not the link to nothing or to the web.
      mentions: [
        c("a"),
        c("b"),
        c("both"),
        c("Left"),
        c("over"),
        c("defined"),
        c("versioned"),
        c("paren(x)"),
        // `[a](<corpus:ruled>` is no inline link, but `<corpus:ruled>` is an
        // autolink, as CommonMark reads it.
        c("ruled"),
      ],
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    },
    [c("crowded")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "Crowded",
      labelFr: "Crowded",
      category: "Thing",
      categoryFr: "Chose",
      description: CROWDED_TEXT,
      descriptionFr: CROWDED_TEXT,
      // Only the first 100 links are read: the link to a is the 101st.
      mentions: [],
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    },
    [c("capped")]: {
      classTitle: "Thing",
      classTitleFr: "Chose",
      classLabel: "Thing",
      classLabelFr: "Chose",
      label: "Capped",
      labelFr: "Capped",
      category: "Thing",
      categoryFr: "Chose",
      description: CAPPED_TEXT,
      descriptionFr: CAPPED_TEXT,
      mentions: [],
      facts: [],
      location: null,
      parent: null,
      status: null,
      version: null,
    },
  },
  superclasses: {
    [c("Thing")]: [],
    [c("Both")]: [c("Left"), c("Right"), c("Thing")],
    // Both and Overrider at one step, Left, Right and Thing at two: Thing is
    // listed once, at its nearest distance.
    [c("Deep")]: [c("Both"), c("Overrider"), c("Left"), c("Right"), c("Thing")],
  },
  subclasses: {
    [c("Thing")]: [
      c("Blank"),
      c("Left"),
      c("Overrider"),
      c("Right"),
      c("Ruled"),
    ],
    [c("Both")]: [c("Deep")],
    [c("Deep")]: [],
  },
  search: [
    { text: "", matches: [] },
    { text: "   ", matches: [] },
    // Tier first, then the label: rankH's label sorts before rankC's and
    // rankG's before all, yet each ranks by its tier.
    {
      text: "RANKED",
      matches: [
        c("rankA"),
        c("rankC"),
        c("rankB"),
        c("rankH"),
        c("rankD"),
        c("rankE"),
        c("rankG"),
        c("rankF"),
      ],
    },
    { text: "astral", matches: [c("astralB"), c("astralA")] },
    { text: "dir/", matches: [c("dir/")] },
    // A thing asserted with two classes is found by the label of the one it
    // is served as, and only by that.
    { text: "zulu", matches: [c("twoTypesA"), c("twoTypesB")] },
    { text: "alpha two", matches: [] },
    { text: "bravo two", matches: [c("tiedTypesA"), c("tiedTypesB")] },
    { text: "yankee", matches: [] },
    { text: "  ranked two  ", matches: [c("rankB")] },
    // The label is read in the language asked for.
    { text: "classé", matches: [] },
    { text: "classé", lang: "fr", matches: [c("rankA")] },
    // Literal text: no pattern, no quoting.
    { text: "r.nked", matches: [] },
    { text: '"\\', matches: [] },
    { text: "rank*", matches: [] },
    {
      text: "item 00",
      matches: ITEMS.slice(0, 10).map((item) => c(`item${item}`)),
    },
    // 101 things: more than the largest page.
    { text: "item", matches: ITEMS.map((item) => c(`item${item}`)) },
  ],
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
        mentions: [],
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
        mentions: [],
        facts: [],
        location: null,
        parent: null,
        status: null,
        version: null,
      },
    },
  },
};
