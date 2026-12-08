/**
 * Desk Generator
 *
 * Generates a desk: a folder of plain HTML pages, one per tab, that a
 * product's people and agents both read. Info comes first; each tab chosen
 * starts empty, saying what it is for, who fills it and when. The words of
 * each tab are the ones its skill declares in the product-design package.
 */

import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type GeneratorDefinition,
  loadTemplateSync,
  type PromptDefinition,
  template,
} from "@canonical/summon-core";
import {
  exists,
  fail,
  flatMap,
  info,
  mkdir,
  sequence_,
  type Task,
  writeFile,
} from "@canonical/task";

import {
  type DeskAnswers,
  type DeskTab,
  PACKAGE_NAME,
  packageVersion,
  validateDeskPath,
} from "../shared/index.js";

// =============================================================================
// Templates
// =============================================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const templatesDir = path.join(__dirname, "..", "templates", "desk");

const load = (file: string) => loadTemplateSync(path.join(templatesDir, file));

/** What a skill declares about the tab it fills (its `tab.json`), and the skill. */
interface TabDeclaration {
  skill: string;
  id: DeskTab;
  title: string;
  file: string;
  rank: number;
  kind: "shared" | "method";
  purpose: string;
  filledFrom: string;
  empty: { headline: string; until: string };
  /** Rules the tab starts with, printed as proposed rules the operator may change. */
  rules?: string[];
}

/** Read on the first `generate()`, never at module evaluation. */
let declared: TabDeclaration[] | undefined;
const declarations = (): TabDeclaration[] => {
  declared ??= JSON.parse(
    readFileSync(path.join(templatesDir, "tabs.json"), "utf-8"),
  ) as TabDeclaration[];
  return declared;
};

// =============================================================================
// Prompts
// =============================================================================

const prompts: PromptDefinition[] = [
  {
    name: "deskPath",
    type: "text",
    message: "Desk directory:",
    default: "desk",
    positional: true,
    validate: validateDeskPath,
    group: "Desk",
  },
  {
    name: "name",
    type: "text",
    message: "Product name:",
    default: "My product",
    validate: (value: unknown) =>
      typeof value === "string" && value.trim() !== ""
        ? true
        : "Product name is required",
    group: "Desk",
  },
  {
    name: "tabs",
    type: "multiselect",
    message: "Tabs to start with (Info is always first):",
    choices: [
      { label: "journeys - personas, jobs and journeys", value: "journeys" },
      { label: "domain - the domain model", value: "domain" },
      { label: "settings - the settings schema", value: "settings" },
      { label: "blocks - the blocks the views need", value: "blocks" },
      { label: "frames - the views, drawn in HTML", value: "frames" },
      { label: "motion - clips of the interactions", value: "motion" },
      { label: "signage - the signs every view shares", value: "signage" },
      { label: "ladder - the work in lanes of pull requests", value: "ladder" },
      { label: "studio - rounds of open explorations", value: "studio" },
    ],
    default: ["journeys", "domain", "frames", "studio"],
    group: "Desk",
  },
];

// =============================================================================
// Generation
// =============================================================================

/** The desk's list: Info, then the chosen tabs in the order their ranks give. */
const manifest = (name: string, tabs: TabDeclaration[]) => ({
  name,
  tabs: [
    { id: "info", title: "Info", file: "index.html", kind: "desk" },
    ...tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      file: tab.file,
      kind: tab.kind,
      skill: tab.skill,
    })),
  ],
  archive: [],
});

/** Where the list sits in desk.js: plain JSON between `window.desk =` and the closing `};`. */
const LIST = /^window\.desk = \{[\s\S]*?\n\};$/m;

/**
 * The starter's desk.js with this desk's list in place of the starter's.
 *
 * @param script - The starter's desk.js.
 * @param name - The product's name.
 * @param tabs - The chosen tabs, in order.
 * @returns The desk.js to write.
 */
const withList = (
  script: string,
  name: string,
  tabs: TabDeclaration[],
): string =>
  script.replace(
    LIST,
    `window.desk = ${JSON.stringify(manifest(name, tabs), null, 2)};`,
  );

function generateFiles(
  dir: string,
  name: string,
  tabs: TabDeclaration[],
): Task<void> {
  const write = (file: string, vars: Record<string, unknown> = {}) => {
    const loaded = load(file);
    return template({
      source: loaded.source,
      content: loaded.content,
      dest: path.join(dir, file.replace(/\.ejs$/, "")),
      vars,
    });
  };
  const page = load("tab.html.ejs");
  return sequence_([
    mkdir(dir),
    writeFile(
      path.join(dir, "desk.js"),
      withList(load("desk.js").content, name, tabs),
    ),
    write("desk.css"),
    write("README.md.ejs", { name, skills: declarations() }),
    write("index.html.ejs", { name, tabs }),
    ...tabs.map((tab) =>
      template({
        source: page.source,
        content: page.content,
        dest: path.join(dir, tab.file),
        vars: { name, tab },
      }),
    ),
  ]);
}

// =============================================================================
// Generator Definition
// =============================================================================

export const generator: GeneratorDefinition<DeskAnswers> = {
  meta: {
    name: "desk",
    displayName: PACKAGE_NAME,
    description:
      "Generate a desk: a folder of plain HTML pages, one per tab, that a product's people and agents both read",
    version: packageVersion(),
    help: `Generate a desk for a product's design.

A desk is a folder of plain HTML pages, one per tab, behind a line of tabs:
  - index.html: Info, always first. What the product is, who decides, and
    the rulings, each with an identifier and a state
  - one page per tab chosen, empty, saying what it is for, which skill fills
    it, and when it will be filled
  - desk.js: the tabs in order, and what draws them on every page. Add a tab
    about anything here
  - desk.css: the shared styles, on one grid
  - README.md: what the desk is, for whoever finds the folder

Nothing is built and nothing is served: open index.html from disk. The
folder is named as given, so a desk among numbered records takes a
numbered name (exhibits/03.desk).

TABS (--tabs, comma-separated; Info is always there):
  journeys  personas, jobs and journeys          (desk-map-journeys)
  domain    the domain model                     (desk-model-domains)
  settings  the settings schema                  (desk-model-settings)
  blocks    the blocks the views need            (desk-map-blocks)
  frames    the views, drawn in HTML             (desk-draw-frames)
  motion    clips of the interactions            (desk-animate-frames)
  signage   the signs every view shares          (desk-design-signage)
  ladder    the work in lanes of pull requests   (desk-plan-ladder)
  studio    rounds of open explorations          (desk-run-studio)

The desk opens from disk: open index.html. Fill a tab with its skill
(\`pragma skill lookup desk-map-journeys\`); keep the desk with desk-assemble.`,
    examples: [
      "summon desk",
      'summon desk docs/desk --name="Adoption tracker"',
      "summon desk desk --tabs=journeys,domain,studio",
      'summon desk exhibits/03.desk --name="Idioma"',
    ],
  },

  prompts,

  generate: (answers) => {
    const deskPath = answers.deskPath.trim().replace(/\/+$/, "");
    const name = answers.name.trim();
    const chosen = new Set<DeskTab>(answers.tabs ?? []);
    const tabs = declarations()
      .filter((tab) => chosen.has(tab.id))
      .sort((one, other) => one.rank - other.rank);

    return flatMap(exists(deskPath), (present) => {
      if (present) {
        return fail({
          code: "DESK_DEST_EXISTS",
          message:
            `"${deskPath}" already exists. Generating over it would let ` +
            "--undo delete files that were there before. Choose another " +
            "directory, or keep the desk that is there with desk-assemble.",
        });
      }
      return sequence_([
        info(`Creating the desk of ${name}: ${deskPath}`),
        generateFiles(deskPath, name, tabs),
        info(""),
        info("Open it from disk:"),
        info(`  ${path.join(deskPath, "index.html")}`),
        info(""),
      ]);
    });
  },
};

export default generator;
