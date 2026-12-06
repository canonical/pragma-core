/**
 * The distribution the machinery's tests run as: installed before every test
 * file (`setupDistribution.ts`) and by the test entry spawned processes run
 * (`entry.ts`).
 *
 * An example graph of recipes, in a namespace no shipped distribution uses,
 * declaring every optional part of a distribution — a snapshot, skills, an
 * editor extension, a vocabulary, a check — so each part of the machinery runs, and a
 * test that passes here passes on the machinery alone.
 */

import { fileURLToPath } from "node:url";
import pkg from "../../package.json" with { type: "json" };
import type {
  Distribution,
  DistributionConfig,
} from "../kernel/distribution/types.js";
import { bakePack } from "./fixtures/example/bakery.js";
import { servingsCheck } from "./fixtures/example/checks.js";
import {
  exampleGeneratorSurface,
  exampleGenerators,
  loadExampleGenerators,
} from "./fixtures/example/generators.js";
import { menuPack } from "./fixtures/example/menus.js";
import { exampleSnapshot } from "./fixtures/example/snapshot.js";
import { RECIPE_PREFIXES, recipePack } from "./fixtures/packs/recipe.js";

/** The example distribution's configuration. */
export const testConfig: DistributionConfig = {
  name: "recipes",
  help: "Explore the recipe graph",
  colophon: {
    markdown: "Made by the kitchen, one dish at a time.",
    summary: "Kitchen-made.",
  },
  issuesUrl: "https://example.invalid/recipes/issues",
  packs: [
    {
      name: "@example/recipes",
      source: "git+https://example.invalid/recipes.git#main",
      stories: [recipePack, menuPack, bakePack],
    },
  ],
  prefixes: { ex: RECIPE_PREFIXES.ex as string },
  channel: "normal",
  detail: "standard",
  // 32 tools measured at about 4,428 estimated tokens, plus about a tenth.
  catalogueBudget: 4850,
  orientation: {
    model:
      "Every recipe is one entity; its cuisine is data on the entity and scopes nothing.",
    notes: [
      "Dishes, meals and menus are all recipes: read every one of them through the recipe tools (recipe_list, recipe_lookup).",
    ],
    domainTools: ["recipe_list", "recipe_lookup"],
    exampleEntity: "ex:pancakes",
  },
  generators: exampleGenerators,
  editorExtension: {
    title: "Recipes LSP extension",
    label: "Recipes extension",
    summary:
      "Install the recipes extension into the VS Code-family editors on this machine.",
    useWhen: "when asked to install only the recipes editor extension",
    publisher: "example",
    name: "recipes-lsp-extension",
    minVersion: "1.0.0",
    package: "@example/recipes-lsp-extension",
    vsix: "recipes-lsp.vsix",
  },
};

export const testDistribution: Distribution = {
  config: testConfig,
  configFile: "recipes.conf.ts",
  vocabulary: {
    altName: "ex:title",
    prompt: {
      type: "ex:Prompt",
      body: "ex:promptBody",
      argument: "ex:promptArgument",
      argName: "ex:argName",
      argRequired: "ex:argRequired",
    },
  },
  package: {
    name: "@example/recipes-cli",
    version: pkg.version,
    engines: { node: ">=24" },
    url: import.meta.url,
  },
  // Absolute: the example is no installed package with a root of its own.
  skillsDir: fileURLToPath(
    new URL("./fixtures/example/bundled-skills", import.meta.url),
  ),
  checks: [servingsCheck],
  ...(() => {
    const embedded = exampleSnapshot();
    return embedded === undefined ? {} : { embedded };
  })(),
  ...(() => {
    const generatorSurface = exampleGeneratorSurface();
    return generatorSurface === undefined
      ? {}
      : { generatorSurface, loadGenerators: loadExampleGenerators };
  })(),
};
