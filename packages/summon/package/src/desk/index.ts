/**
 * Desk Generator
 *
 * Generates a desk: a folder of plain HTML pages, one per tab, that a
 * product's people and agents both read. Info comes first; each tab chosen
 * starts empty, saying what it is for, who fills it and when. The words of
 * each tab are the ones its skill declares in the product-design package.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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
    message: "Tabs after Info:",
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
  {
    name: "withComponents",
    // Flag only. Existing complete batch invocations must stay complete.
    when: () => false,
    type: "confirm",
    message: "Copy local @canonical/lit-desk?",
    default: false,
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
    () => `window.desk = ${JSON.stringify(manifest(name, tabs), null, 2)};`,
  );

/** Resolve from the author's project, even when the CLI is installed globally. */
function deskAssets(directory: string) {
  const local = createRequire(path.resolve(directory, "package.json"));
  const dist = path.dirname(local.resolve("@canonical/lit-desk/desk.css"));
  return ["desk.js", "desk.css", "NOTICE.txt"].map((file) => ({
    file,
    content: readFileSync(path.join(dist, file), "utf8"),
  }));
}

/** Generate an autonomous desk with optional links to its collection. */
export function generateDeskFiles(
  dir: string,
  name: string,
  selected: DeskTab[],
  options: {
    withComponents?: boolean;
    cwd?: string;
    collection?: boolean;
  } = {},
): Task<void> {
  const {
    withComponents = false,
    cwd = process.cwd(),
    collection = false,
  } = options;
  const tabs = declarations()
    .filter((tab) => selected.includes(tab.id))
    .sort((one, other) => one.rank - other.rank);
  let assets: ReturnType<typeof deskAssets> = [];
  if (withComponents) {
    try {
      assets = deskAssets(cwd);
    } catch (error) {
      return fail({
        code: "DESK_COMPONENTS_MISSING",
        message:
          "Install or link @canonical/lit-desk in the current project or omit --with-components. " +
          String(error),
      });
    }
  }
  const write = (file: string, vars: Record<string, unknown> = {}) => {
    const loaded = load(file);
    return template({
      source: loaded.source,
      content: loaded.content,
      dest: path.join(dir, file.replace(/\.ejs$/, "")),
      vars: { ...vars, withComponents, collection },
    });
  };
  const page = load("tab.html.ejs");
  return sequence_([
    mkdir(dir),
    ...(assets.length
      ? [
          mkdir(path.join(dir, "vendor")),
          ...assets.map(({ file, content }) =>
            writeFile(path.join(dir, "vendor", file), content, {
              verbatim: true,
            }),
          ),
        ]
      : []),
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
        vars: { name, tab, withComponents, collection },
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
    description: "Create a product desk with one HTML page per tab",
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

Use --with-components to copy a locally installed or linked @canonical/lit-desk
build into vendor/ for a searchable sidebar and optional interactive views.
No packages are fetched. Omit the flag for plain HTML tabs.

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

  generate: (answers, cwd) => {
    const deskPath = answers.deskPath.trim().replace(/\/+$/, "");
    const name = answers.name.trim();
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
        generateDeskFiles(deskPath, name, answers.tabs ?? [], {
          withComponents: answers.withComponents,
          cwd,
        }),
        info(""),
        info("Open it from disk:"),
        info(`  ${path.join(deskPath, "index.html")}`),
        info(""),
      ]);
    });
  },
};

export default generator;
