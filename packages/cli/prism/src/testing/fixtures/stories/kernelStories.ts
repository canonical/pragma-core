/**
 * Fully authored example stories over the recipe graph, for the kernel tests
 * that exercise what the compiler does with a story's guidance and verbs:
 * definition-level and lookup-level tool descriptions, questions and
 * examples, and an extra list-shaped verb.
 *
 * The test distribution's own `recipe` story is deliberately minimal (the
 * generic-pack proof); these are the rich ones, compiled by the tests that
 * need them, never installed.
 */

import { compileStoryModule } from "../../../kernel/packs/compile.js";
import type { PackDefinition } from "../../../kernel/packs/types.js";
import { distributionSource } from "../../../kernel/packs/types.js";
import type { CapabilityModule } from "../../../kernel/spec/types.js";
import { RECIPE_PREFIXES } from "../packs/recipe.js";

/** A dish story: every guidance field authored, one extra verb. */
export const dishStory: PackDefinition = {
  noun: "dish",
  description: "List the dishes.",
  toolDescription:
    "List dishes: one ROW per dish — its IRI, title and cuisine. Take a row's title VERBATIM to dish_lookup for the method.",
  useWhen: "when asked which dishes the kitchen can make",
  example: { cuisine: ["spanish", "breakfast"] },
  list: {
    query: [
      "SELECT ?uri ?name ?cuisine WHERE {",
      "  ?uri a ex:Recipe ;",
      "       ex:title ?name .",
      "  OPTIONAL { ?uri ex:cuisine ?cuisine }",
      "}",
      "ORDER BY ?name",
    ].join("\n"),
    columns: [
      { field: "uri", label: "IRI" },
      { field: "name", label: "Title" },
      { field: "cuisine", label: "Cuisine" },
    ],
    filters: [
      {
        param: "cuisine",
        variable: "cuisine",
        match: "set",
        vocabulary: {
          query:
            "SELECT DISTINCT ?cuisine WHERE { ?uri a ex:Recipe ; ex:cuisine ?cuisine . }",
          variable: "cuisine",
        },
        description: "Filter by cuisine.",
      },
    ],
    // An empty answer here means the filter: cuisines come from the graph.
    emptyRecovery: {
      message: "Cuisines come from the graph — read them out.",
      call: { verb: "dish cuisines" },
    },
  },
  verbs: [
    {
      verb: "cuisines",
      description: "List the cuisines with their dish counts.",
      toolDescription:
        "List every cuisine the kitchen cooks, with the number of dishes in each.",
      useWhen: "when asked which cuisines the kitchen covers",
      query: [
        "SELECT ?name (COUNT(?uri) AS ?count) WHERE {",
        "  ?uri a ex:Recipe ;",
        "       ex:cuisine ?name .",
        "}",
        "GROUP BY ?name",
        "ORDER BY ?name",
      ].join("\n"),
      columns: [
        { field: "name", label: "Cuisine" },
        { field: "count", label: "Dishes" },
      ],
    },
  ],
  lookup: {
    by: "ex:title",
    type: "ex:Recipe",
    toolDescription:
      "Get one dish in full: its cuisine and its method, by title.",
    useWhen: "when asked how to cook one dish",
    example: { name: ["Pancakes", "Gazpacho"] },
    fields: [{ name: "cuisine", property: "ex:cuisine", label: "Cuisine" }],
    sections: [
      { name: "method", property: "ex:instructions", label: "Method" },
    ],
  },
};

/** The dish story, compiled the way a distribution's own stories are. */
export const dishModule: CapabilityModule = compileStoryModule(
  dishStory,
  distributionSource("recipes.conf.ts"),
  RECIPE_PREFIXES,
);
