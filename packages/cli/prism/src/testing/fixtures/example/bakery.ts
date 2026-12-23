/**
 * The example distribution's bakery: the `bake` noun, here so the parts of the
 * pack grammar the recipes and menus leave idle run on the suite's own
 * distribution — a GraphQL lookup over an interface (`graphqlType`), a nested
 * expand through a relation asserted only in reverse, a SPARQL-lane expand
 * inside it with a declared order (`orderBy`), a cell holding a set of values
 * (`many`), a cell blank on the entity's own row, and names derived from the
 * IRI for the bakes that carry none (`nameFallback`).
 *
 * The graph's shapes are the ones those features exist for:
 *
 * - `ex:Bake` is an interface over three classes, and `ex:hasFilling` is
 *   declared on `ex:Bread` alone, so a document reaches it through a fragment
 *   scoped to the subtype.
 * - Ingredients assert only `ex:inGroup`; the forward `ex:hasIngredient` is its
 *   declared inverse, so the compiled inverse-union resolver must find them.
 * - A pairing's columns are read through property paths, a set of values and
 *   a comparison with the entity's own name, which only the SPARQL lane can
 *   express. Two of sourdough's pairings differ only in season and rank, and
 *   all are declared out of reading order, so only the expand's own ORDER BY
 *   puts them right.
 * - Focaccia's method is an EMPTY literal, so a section with nothing to say
 *   prints no heading, beside sourdough's Markdown method with its own
 *   sub-headings.
 * - The cakes carry no `ex:bakeName`: the list publishes a name derived from
 *   the IRI, and the lookup answers to the same one.
 */

import type { PackDefinition } from "../../../kernel/packs/types.js";

/** The bakery graph: ovens, bakes, ingredients, traits, drinks and pairings. */
export const BAKERY_TTL = `
@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Bake a owl:Class .
ex:Bread a owl:Class ; rdfs:subClassOf ex:Bake .
ex:Cake a owl:Class ; rdfs:subClassOf ex:Bake .
ex:Filling a owl:Class ; rdfs:subClassOf ex:Bake .
ex:Oven a owl:Class .
ex:IngredientGroup a owl:Class .
ex:Ingredient a owl:Class .
ex:Trait a owl:Class .

ex:bakeName a owl:DatatypeProperty ;
  rdfs:domain ex:Bake ; rdfs:domain ex:IngredientGroup ;
  rdfs:domain ex:Ingredient ; rdfs:domain ex:Trait ; rdfs:range xsd:string .
ex:oven a owl:ObjectProperty, owl:FunctionalProperty ;
  rdfs:domain ex:Bake ; rdfs:range ex:Oven .
ex:blurb a owl:DatatypeProperty ; rdfs:domain ex:Bake ; rdfs:range xsd:string .
ex:method a owl:DatatypeProperty ; rdfs:domain ex:Bake ; rdfs:range xsd:string .
ex:shape a owl:DatatypeProperty ; rdfs:domain ex:Bake ; rdfs:range xsd:string .

ex:hasIngredientGroup a owl:ObjectProperty ; rdfs:domain ex:Bake ; rdfs:range ex:IngredientGroup .
ex:inGroup a owl:ObjectProperty ; rdfs:domain ex:Ingredient ; rdfs:range ex:IngredientGroup .
ex:hasIngredient a owl:ObjectProperty ; rdfs:domain ex:IngredientGroup ; rdfs:range ex:Ingredient ;
  owl:inverseOf ex:inGroup ; rdfs:label "hasIngredient" .

ex:hasTrait a owl:ObjectProperty ; rdfs:domain ex:Bake ; rdfs:range ex:Trait .
ex:traitType a owl:DatatypeProperty ; rdfs:domain ex:Trait ; rdfs:range xsd:string .
ex:optional a owl:DatatypeProperty ; rdfs:domain ex:Trait ; rdfs:range xsd:boolean .

# Declared on ex:Bread, not ex:Bake: reached through a subtype fragment.
ex:hasFilling a owl:ObjectProperty ; rdfs:domain ex:Bread ; rdfs:range ex:Filling .

ex:Pairing a owl:Class .
ex:Drink a owl:Class .
ex:Vessel a owl:Class .
ex:hasPairing a owl:ObjectProperty ; rdfs:domain ex:Bake ; rdfs:range ex:Pairing .
ex:pairsWith a owl:ObjectProperty, owl:FunctionalProperty ;
  rdfs:domain ex:Pairing ; rdfs:range ex:Drink .
ex:viaBake a owl:ObjectProperty ; rdfs:domain ex:Pairing ; rdfs:range ex:Bake .
ex:rank a owl:DatatypeProperty ; rdfs:domain ex:Pairing ; rdfs:range xsd:integer .
ex:moment a owl:DatatypeProperty ; rdfs:domain ex:Pairing ; rdfs:range xsd:string .
ex:servedIn a owl:ObjectProperty ; rdfs:domain ex:Drink ; rdfs:range ex:Vessel .
ex:serving a owl:DatatypeProperty ; rdfs:domain ex:Pairing ; rdfs:range xsd:string .
ex:season a owl:DatatypeProperty ; rdfs:domain ex:Pairing ; rdfs:range xsd:string .

ex:stone a ex:Oven ; ex:bakeName "stone" .
ex:deck a ex:Oven ; ex:bakeName "deck" .

ex:sourdough a ex:Bread ;
  ex:bakeName "Sourdough" ;
  ex:oven ex:stone ;
  ex:blurb "A slow loaf with an open crumb and a dark crust." ;
  ex:method "Feed the starter the night before.\\n\\n### Mixing\\n\\n- Mix flour and water first.\\n\\n### Baking\\n\\n- Bake hot, then lower the heat." ;
  ex:shape "root: loaf; children: crust, crumb" ;
  ex:hasIngredientGroup ex:group.flour, ex:group.seeds ;
  ex:hasTrait ex:sourdough.trait.scored ;
  ex:hasFilling ex:sourdough.walnut ;
  ex:hasPairing ex:pairing.sourdough.reserve, ex:pairing.sourdough.red,
    ex:pairing.sourdough.cider, ex:pairing.sourdough.walnut .

ex:focaccia a ex:Bread ;
  ex:bakeName "Focaccia" ;
  ex:oven ex:stone ;
  ex:blurb "A flat oiled bread dimpled by hand." ;
  ex:method "" ;
  ex:shape "root: slab; children: dimples, oil" ;
  ex:hasIngredientGroup ex:group.oil ;
  ex:hasTrait ex:focaccia.trait.salted ;
  ex:hasPairing ex:pairing.focaccia.red .

ex:sourdough.walnut a ex:Filling ; ex:bakeName "Walnut Filling" .

# Cakes carry no ex:bakeName: named from their IRI by the list and the lookup.
ex:cake.carrot.spiced a ex:Cake ;
  ex:oven ex:deck ;
  ex:blurb "A carrot cake with more spice than sugar." .
ex:cake.lemon a ex:Cake ;
  ex:oven ex:deck ;
  ex:blurb "A lemon drizzle cake." .

ex:drink.red a ex:Drink ; rdfs:label "red wine" ;
  ex:servedIn ex:vessel.tumbler, ex:vessel.goblet .
ex:drink.reserve a ex:Drink ; rdfs:label "reserve red" ; ex:servedIn ex:vessel.goblet .
ex:drink.cider a ex:Drink ; rdfs:label "cider" ; ex:servedIn ex:vessel.pint .
ex:drink.port a ex:Drink ; rdfs:label "port" ; ex:servedIn ex:vessel.copita .
ex:vessel.tumbler a ex:Vessel ; rdfs:label "tumbler" .
ex:vessel.goblet a ex:Vessel ; rdfs:label "goblet" .
ex:vessel.pint a ex:Vessel ; rdfs:label "pint" .
ex:vessel.copita a ex:Vessel ; rdfs:label "copita" .

# Declared out of reading order (moment, then serving, then rank) on purpose.
ex:pairing.sourdough.reserve a ex:Pairing ;
  ex:pairsWith ex:drink.reserve ;
  ex:serving "glass" ; ex:season "winter" ;
  ex:rank 2 ; ex:viaBake ex:sourdough ; ex:moment "dinner" .
ex:pairing.sourdough.red a ex:Pairing ;
  ex:pairsWith ex:drink.red ;
  ex:serving "glass" ; ex:season "any" ;
  ex:rank 1 ; ex:viaBake ex:sourdough ; ex:moment "dinner" .
ex:pairing.sourdough.cider a ex:Pairing ;
  ex:pairsWith ex:drink.cider ;
  ex:serving "pint" ; ex:season "summer" ;
  ex:rank 1 ; ex:viaBake ex:sourdough ; ex:moment "dinner" .
# Reached through the filling, so its via differs from the bake and prints.
ex:pairing.sourdough.walnut a ex:Pairing ;
  ex:pairsWith ex:drink.port ;
  ex:serving "glass" ; ex:season "any" ;
  ex:rank 1 ; ex:viaBake ex:sourdough.walnut ; ex:moment "afters" .
# Focaccia's one pairing is sourdough's, reached through the loaf it is served beside.
ex:pairing.focaccia.red a ex:Pairing ;
  ex:pairsWith ex:drink.red ;
  ex:serving "glass" ; ex:season "any" ;
  ex:rank 1 ; ex:viaBake ex:sourdough ; ex:moment "aperitivo" .

ex:sourdough.trait.scored a ex:Trait ;
  ex:bakeName "scored" ; ex:traitType "boolean" ; ex:optional true .
ex:focaccia.trait.salted a ex:Trait ;
  ex:bakeName "salted" ; ex:traitType "boolean" ; ex:optional false .

# Groups carry NO forward ex:hasIngredient; ingredients assert only ex:inGroup.
ex:group.flour a ex:IngredientGroup ; ex:bakeName "flour" .
ex:group.seeds a ex:IngredientGroup ; ex:bakeName "seeds" .
ex:group.oil a ex:IngredientGroup ; ex:bakeName "oil" .

ex:ingredient.rye a ex:Ingredient ; ex:bakeName "rye" ; ex:inGroup ex:group.flour .
ex:ingredient.wheat a ex:Ingredient ; ex:bakeName "wheat" ; ex:inGroup ex:group.flour .
ex:ingredient.sesame a ex:Ingredient ; ex:bakeName "sesame" ; ex:inGroup ex:group.seeds .
ex:ingredient.olive a ex:Ingredient ; ex:bakeName "olive" ; ex:inGroup ex:group.oil .
ex:ingredient.rosemary a ex:Ingredient ; ex:bakeName "rosemary" ; ex:inGroup ex:group.oil .
`;

/**
 * How deep the probe roster fans in: past the entity read's fan-in threshold,
 * so the read samples it. Generated rather than written out, because the count
 * is the whole point of the case and 22 hand-copied lines invite someone to
 * tidy one away.
 */
const ROSTER_MEMBER_COUNT = 22;

/**
 * Neighbourhood-read probes, appended to the example graph by the entity-read
 * tests alone (they are not in the snapshot). Typed `ex:Probe`, which is not
 * declared as a class, so they enter no list and no class listing.
 */
export const BAKERY_PROBES_TTL = `
@prefix ex: <https://example.com/recipes#> .

# A STRING that begins with the ex: namespace: read through a lossy string view
# it is indistinguishable from an IRI.
ex:literalTrap a ex:Probe ;
  ex:bakeName "literal trap" ;
  ex:photo "https://example.com/recipes#not-an-iri" .

# Blank-node objects, which re-mint on every load: inlined as records, ordered
# by content rather than by label.
ex:blankHolder a ex:Probe ;
  ex:bakeName "blank holder" ;
  ex:note [ a ex:Note ; ex:noteType "decision" ; ex:noteText "Split the dough." ] ;
  ex:note [ a ex:Note ; ex:noteType "revision" ; ex:noteText "Renamed the loaf." ] .

# Blank nodes under TWO predicates: keyed by node alone, one edge vanished.
ex:doubleLinked a ex:Probe ;
  ex:bakeName "double linked" ;
  ex:note [ a ex:Note ; ex:noteType "decision" ] ;
  ex:tastingNote [ a ex:Note ; ex:noteType "note" ] .

# An RDF 1.2 directional literal.
ex:directional a ex:Probe ;
  ex:bakeName "مرحبا"@ar--rtl .

# A hub 22 deep under one predicate, with ONE quieter edge under another.
ex:rosterHub a ex:Probe ; ex:bakeName "roster hub" .
ex:probe.quiet a ex:Probe ; ex:hasFilling ex:rosterHub .
${Array.from(
  { length: ROSTER_MEMBER_COUNT },
  (_, index) => `ex:probe.member${index} a ex:Probe ; ex:oven ex:rosterHub .`,
).join("\n")}
`;

/**
 * The addressing overlay, appended by the lookup-addressing tests alone: two
 * bakes sharing one name (declared zeta-first, so store order and IRI order
 * disagree), a bake with no name at all, and one whose name carries a trailing
 * space, the way names copied out of a source document arrive.
 */
export const BAKERY_AMBIGUOUS_TTL = `
@prefix ex: <https://example.com/recipes#> .

ex:zeta.bun a ex:Bread ;
  ex:bakeName "Bun" ;
  ex:oven ex:stone ;
  ex:blurb "The zeta bun — declared first, sorts last." .

ex:alpha.bun a ex:Bread ;
  ex:bakeName "Bun" ;
  ex:oven ex:deck ;
  ex:blurb "The alpha bun — declared last, sorts first." .

ex:nameless.loaf a ex:Bread ;
  ex:oven ex:stone ;
  ex:blurb "Carries no ex:bakeName; addressable only by IRI." .

ex:padded.baguette a ex:Bread ;
  ex:bakeName "Baguette " ;
  ex:oven ex:stone ;
  ex:blurb "Its ex:bakeName carries a trailing space." .
`;

/** The `bake` noun over {@link BAKERY_TTL}. */
export const bakePack: PackDefinition = {
  noun: "bake",
  description: "List the bakes.",
  useWhen: "when asked which breads and cakes the bakery makes",
  list: {
    // The same derived name the lookup's `nameFallback` answers to: the IRI's
    // local name, its dots published as slashes.
    query: [
      "SELECT ?uri ?name ?blurb WHERE {",
      "  VALUES ?class { ex:Bread ex:Cake ex:Filling }",
      "  ?uri a ?class .",
      "  OPTIONAL { ?uri ex:bakeName ?n . }",
      '  BIND(COALESCE(?n, REPLACE(REPLACE(STR(?uri), "^.*[#/]", ""), "\\\\.", "/")) AS ?name)',
      "  OPTIONAL { ?uri ex:blurb ?blurb . }",
      "}",
      "ORDER BY ?name",
    ].join("\n"),
    columns: [
      { field: "uri", label: "IRI" },
      { field: "name", label: "Name" },
      { field: "blurb", label: "Blurb" },
    ],
  },
  lookup: {
    source: "graphql",
    by: "ex:bakeName",
    types: ["ex:Bread", "ex:Cake", "ex:Filling"],
    graphqlType: "Bake",
    nameFallback: "iri",
    useWhen: "when asked how one bake is made",
    example: { name: ["Sourdough", "Focaccia"], detail: "detailed" },
    fields: [
      { name: "oven", property: "ex:oven", label: "Oven" },
      { name: "blurb", property: "ex:blurb", label: "Blurb" },
    ],
    sections: [
      { name: "method", property: "ex:method", label: "Method" },
      {
        name: "shape",
        property: "ex:shape",
        label: "Shape",
        kind: "code",
        level: "detailed",
      },
    ],
    expand: [
      {
        name: "ingredients",
        heading: "Ingredients",
        relation: "ex:hasIngredientGroup",
        level: "standard",
        select: [
          { name: "group", property: "ex:bakeName" },
          {
            name: "items",
            relation: "ex:hasIngredient",
            select: [{ name: "name", property: "ex:bakeName" }],
          },
        ],
      },
      {
        name: "pairings",
        heading: "Pairings",
        kind: "table",
        relation: "ex:hasPairing",
        source: "sparql",
        level: "detailed",
        orderBy: ["moment", "serving", "rank"],
        note: "Rank is the drink's place in the pairing's order of preference, first wins.",
        select: [
          { name: "drink", property: "ex:pairsWith/rdfs:label" },
          {
            name: "glasses",
            property: "ex:pairsWith/ex:servedIn/rdfs:label",
            many: true,
          },
          { name: "moment", property: "ex:moment" },
          { name: "serving", property: "ex:serving" },
          { name: "season", property: "ex:season" },
          { name: "rank", property: "ex:rank" },
          {
            name: "via",
            property: "ex:viaBake/ex:bakeName",
            blankWhenSelf: true,
          },
        ],
      },
    ],
    disclosure: {
      levels: ["summary", "standard", "detailed"],
      default: "summary",
    },
  },
};
