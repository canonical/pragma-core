/**
 * A richer example noun over the recipe namespace: `dish`, declaring every
 * part of the read grammar a parameterized suite sweeps — a list filter whose
 * vocabulary is read from the graph, a search, an empty-state recovery, an
 * extra verb with counts (zeros included), a lookup with fields, expanded
 * relations gated by detail level, a disclosure ladder and a sample.
 *
 * {@link KITCHEN_TTL} carries the recipe graph's individuals too, so the test
 * distribution's own `recipe` noun reads the same store, and one prompt in the
 * test distribution's prompt vocabulary (`ex:Prompt`).
 */

import type { PackDefinition } from "../../../kernel/packs/types.js";
import { BAKERY_TTL } from "../example/bakery.js";
import { MENU_TTL } from "../example/menus.js";
import { RECIPE_TTL } from "./recipe.js";

/** The kitchen graph: the recipes, their cuisines (one with none) and steps. */
export const KITCHEN_TTL = `${RECIPE_TTL}${MENU_TTL}${BAKERY_TTL}
@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Cuisine a owl:Class .
ex:Step a owl:Class .
ex:slug a owl:DatatypeProperty ; rdfs:domain ex:Cuisine ; rdfs:range xsd:string .
ex:hasCuisine a owl:ObjectProperty ; rdfs:domain ex:Recipe ; rdfs:range ex:Cuisine .
ex:summary a owl:DatatypeProperty ; rdfs:domain ex:Recipe ; rdfs:range xsd:string .
ex:step a owl:ObjectProperty ; rdfs:domain ex:Recipe ; rdfs:range ex:Step .
ex:tip a owl:ObjectProperty ; rdfs:domain ex:Recipe ; rdfs:range ex:Step .
ex:text a owl:DatatypeProperty ; rdfs:domain ex:Step ; rdfs:range xsd:string .

ex:breakfast a ex:Cuisine ; ex:slug "breakfast" .
ex:spanish a ex:Cuisine ; ex:slug "spanish" .
ex:nordic a ex:Cuisine ; ex:slug "nordic" .

ex:pancakes rdfs:label "Pancakes" ;
  ex:hasCuisine ex:breakfast ;
  ex:summary "Thin, quick, and best eaten at once." ;
  ex:step ex:pancakes-step-1 ;
  ex:tip ex:pancakes-tip-1 .
ex:pancakes-step-1 a ex:Step ; ex:text "Whisk flour, eggs and milk." .
ex:pancakes-tip-1 a ex:Step ; ex:text "Rest the batter for ten minutes." .

ex:gazpacho rdfs:label "Gazpacho" ;
  ex:hasCuisine ex:spanish ;
  ex:summary "A cold soup for a hot day." ;
  ex:step ex:gazpacho-step-1 ;
  ex:tip ex:gazpacho-tip-1 .
ex:gazpacho-step-1 a ex:Step ; ex:text "Blend the tomatoes with the peppers." .
ex:gazpacho-tip-1 a ex:Step ; ex:text "Chill the bowls too." .

ex:paella a ex:Recipe ;
  rdfs:label "Paella" ;
  ex:title "Paella" ;
  ex:cuisine "spanish" ;
  ex:instructions "Toast the rice, add the stock, leave it alone." ;
  ex:hasCuisine ex:spanish ;
  ex:summary "Rice from the pan's edge to its middle." ;
  ex:step ex:paella-step-1 ;
  ex:tip ex:paella-tip-1 .
ex:paella-step-1 a ex:Step ; ex:text "Toast the rice in the oil." .
ex:paella-tip-1 a ex:Step ; ex:text "Do not stir once the stock is in." .

ex:Prompt a owl:Class .
ex:promptBody a owl:DatatypeProperty ; rdfs:domain ex:Prompt ; rdfs:range xsd:string .
ex:promptArgument a owl:ObjectProperty ; rdfs:domain ex:Prompt .
ex:argName a owl:DatatypeProperty ; rdfs:range xsd:string .
ex:argRequired a owl:DatatypeProperty ; rdfs:range xsd:boolean .

ex:prompt.cook-a-dish a ex:Prompt ;
  rdfs:label "cook-a-dish" ;
  rdfs:comment "Cook one dish from the kitchen, step by step." ;
  ex:promptBody "You are cooking {{dishName}}. 1) dish_lookup {{dishName}} --detail detailed for its steps and tips. 2) Follow the steps in order." ;
  ex:promptArgument [ ex:argName "dishName" ; rdfs:comment "The dish to cook (e.g. Paella)." ; ex:argRequired false ] .
`;

/** The `dish` noun over {@link KITCHEN_TTL}. */
export const dishPack: PackDefinition = {
  noun: "dish",
  description: "List all dishes.",
  toolDescription:
    "List dishes: one row per dish — its IRI, name, cuisine and summary. Take a row's `name` verbatim to dish_lookup. Optionally filter by cuisine slug (dish_cuisines lists them) or by search term.",
  useWhen: "when asked which dishes the kitchen makes",
  example: { cuisine: ["spanish"] },
  list: {
    query: [
      "SELECT ?uri ?name ?cuisine ?summary WHERE {",
      "  ?uri a ex:Recipe ;",
      "       rdfs:label ?name ;",
      "       ex:summary ?summary ;",
      "       ex:hasCuisine ?c .",
      "  ?c ex:slug ?cuisine .",
      "}",
      "ORDER BY ?name",
    ].join("\n"),
    columns: [
      { field: "uri", label: "IRI" },
      { field: "name", label: "Name" },
      { field: "cuisine", label: "Cuisine" },
      { field: "summary", label: "Summary" },
    ],
    filters: [
      {
        param: "cuisine",
        variable: "cuisine",
        match: "set",
        vocabulary: {
          query: [
            "SELECT DISTINCT ?slug WHERE {",
            "  ?c a ex:Cuisine ;",
            "     ex:slug ?slug .",
            "}",
          ].join("\n"),
          variable: "slug",
        },
        description: "Filter by cuisine slug.",
      },
    ],
    search: {
      variables: ["name", "summary"],
      description: "Search in name and summary.",
    },
    emptyRecovery: {
      message:
        "Cuisine slugs come from the graph — read them out rather than guessing.",
      call: { verb: "dish cuisines" },
    },
  },
  verbs: [
    {
      verb: "cuisines",
      description: "List all cuisines with the number of dishes in each.",
      toolDescription:
        "List every cuisine with its dish count, zeros included. Use this to pick a valid slug before filtering dish_list.",
      useWhen: "when asked which cuisines the kitchen covers",
      query: [
        "SELECT ?name (COUNT(DISTINCT ?dish) AS ?count) WHERE {",
        "  ?c a ex:Cuisine ;",
        "     ex:slug ?name .",
        "  OPTIONAL { ?dish ex:hasCuisine ?c . }",
        "}",
        "GROUP BY ?name",
        "ORDER BY ?name",
      ].join("\n"),
      columns: [
        { field: "name", label: "Cuisine" },
        { field: "count", label: "Dishes" },
      ],
      emptyRecovery: {
        message: "No cuisines at all means the store did not load.",
        call: { verb: "doctor" },
      },
    },
  ],
  lookup: {
    source: "sparql",
    by: "rdfs:label",
    type: "ex:Recipe",
    description:
      "Look up one or more dishes by name, IRI, or glob. --detail standard adds the steps, --detail detailed adds the tips.",
    toolDescription:
      'Get one or more dishes in full. `detail` defaults to "summary": pass detail: "standard" for the steps and detail: "detailed" for steps and tips.',
    useWhen: "when asked how one dish is made",
    example: { name: ["Paella"], detail: "detailed" },
    fields: [
      { name: "cuisine", property: "ex:hasCuisine/ex:slug", label: "Cuisine" },
      { name: "summary", property: "ex:summary", label: "Summary" },
    ],
    expand: [
      {
        name: "steps",
        heading: "Steps",
        relation: "ex:step",
        select: [{ name: "text", property: "ex:text" }],
        level: "standard",
      },
      {
        name: "tips",
        heading: "Tips",
        relation: "ex:tip",
        select: [{ name: "text", property: "ex:text" }],
        level: "detailed",
      },
    ],
    disclosure: {
      levels: ["summary", "standard", "detailed"],
      default: "summary",
    },
    sample: {
      description: "Return randomly selected complete dishes as exemplars.",
      toolDescription:
        "Return 1–5 randomly selected complete dishes as exemplars. Each call returns different dishes.",
      useWhen: "before your first dish query, to see what a dish looks like",
      example: { count: "2" },
    },
  },
};
