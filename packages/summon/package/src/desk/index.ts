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
    default: [],
    group: "Desk",
  },
  ...deliveryPrompts(),
];

export type Delivery = Pick<DeskAnswers, "plain" | "local">;

export function deliveryPrompts(): PromptDefinition[] {
  return [
    {
      name: "plain",
      type: "confirm",
      message: "Use local HTML and CSS only?",
      when: () => false,
      default: false,
    },
    {
      name: "local",
      type: "confirm",
      message: "Use npm-installed reading tools?",
      when: () => false,
      default: false,
    },
  ];
}

// Release gate: check both assets on npm and jsDelivr before publishing the generators.
const readingVersion = () => {
  const version = process.env.PRAGMA_DESK_VERSION ?? "0.52.0";
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version))
    throw new Error("PRAGMA_DESK_VERSION must pin an exact version");
  return version;
};
export function deliveryInfo({ local, plain }: Delivery, dir: string) {
  return info(
    plain
      ? "Plain HTML and CSS."
      : local
        ? `Install the pinned styles and controls once: npm install --prefix "${dir}"`
        : `Reading tools and styles load from cdn.jsdelivr.net at version ${readingVersion()}. Use --local for npm or --plain for no network.`,
  );
}

type Link = {
  key: string;
  label: string;
  url: string;
  icon?: string;
  items?: Link[];
  mode?: "tree";
};
export function deskFiles(
  dir: string,
  name: string,
  links: Link[],
  delivery: Delivery,
  collection = false,
) {
  const version = readingVersion();
  const modules =
    (collection ? "../../../../desks/" : "") + "node_modules/@canonical/";
  const asset = (pkg: string, file: string) =>
    delivery.local
      ? `${modules}${pkg}/${file}`
      : `https://cdn.jsdelivr.net/npm/@canonical/${pkg}@${version}/${file}`;
  const icon = "favicon.svg";
  const manifest = { name, icon, navigationItems: links };
  const script = `const desk = ${JSON.stringify(manifest, null, 2)};\n\n${load("desk.js").content}`;
  const write = (file: string, content: string) =>
    writeFile(path.join(dir, file), content, { verbatim: true });
  const assets = [
    write(icon, load(icon).content),
    write("desk.css", load("desk.css").content),
    ...(!delivery.plain ? [write("desk.js", script)] : []),
    ...(delivery.local && !collection
      ? [
          write(".gitignore", "node_modules/\n"),
          write(
            "package.json",
            JSON.stringify(
              {
                private: true,
                dependencies: {
                  "@canonical/styles": version,
                  "@canonical/lit-desk": version,
                },
              },
              null,
              2,
            ) + "\n",
          ),
        ]
      : []),
  ];
  const page = (
    file: string,
    title: string,
    body: ReturnType<typeof load>,
    vars: Record<string, unknown>,
  ) =>
    template({
      source: body.source,
      content: load("page.html.ejs").content + body.content,
      dest: path.join(dir, file),
      vars: {
        ...vars,
        title,
        name,
        links,
        plain: !!delivery.plain,
        styles: asset("styles", "src/desk.css"),
        reading: asset("lit-desk", "dist/reading.js"),
      },
    });
  return { assets, page };
}

export function generateDeskFiles(
  dir: string,
  name: string,
  selected: DeskTab[],
  delivery: Delivery,
  collection = false,
): Task<void> {
  const tabs = declarations()
    .filter((tab) => selected.includes(tab.id))
    .sort((a, b) => a.rank - b.rank);
  const links: Link[] = [
    { key: "info", label: "Info", url: "index.html" },
    ...tabs.map(({ id, title, file }) => ({
      key: id,
      label: title,
      url: file,
    })),
  ];
  if (collection) {
    const home = {
      key: "home",
      label: "All desks",
      url: "../../../../desks/index.html",
      icon: "../../../../desks/favicon.svg",
    };
    if (delivery.plain) links.unshift(home);
    else
      links.splice(0, links.length, {
        ...home,
        mode: "tree",
        items: [
          {
            ...links[0],
            label: name,
            icon: "favicon.svg",
            mode: "tree",
            items: links.slice(1),
          },
        ],
      });
  }
  const { assets, page } = deskFiles(dir, name, links, delivery, collection);
  return sequence_([
    mkdir(dir),
    ...assets,
    page("index.html", "Info", load("index.html.ejs"), { tabs }),
    ...tabs.map((tab) =>
      page(tab.file, tab.title, load("tab.html.ejs"), { tab }),
    ),
  ]);
}

// Generator Definition
// =============================================================================

export const generator: GeneratorDefinition<DeskAnswers> = {
  meta: {
    name: "desk",
    displayName: PACKAGE_NAME,
    description: "Create a product desk with one HTML page per tab",
    version: packageVersion(),
    help: `Generate a desk for a product's design.

Open index.html from disk. desk.js declares navigationItems. The menu and browser tab share favicon.svg. Override the defaults in desk.css.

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

The default loads pinned styles and reading tools from cdn.jsdelivr.net.
Use --plain for local HTML and CSS, or --local to generate an npm manifest for offline reading.

The desk opens from disk: open index.html. Fill a tab with its skill
(\`pragma skill lookup desk-map-journeys\`); keep the desk with desk-assemble.`,
    examples: [
      "summon desk",
      'summon desk docs/desk --name="Adoption tracker"',
      "summon desk desk --tabs=journeys,domain,studio",
      'summon desk exhibits/03.desk --name="Task list"',
    ],
  },

  prompts,

  generate: (answers) => {
    const deskPath = answers.deskPath.trim().replace(/\/+$/, "");
    const name = answers.name.trim();
    if (answers.plain && answers.local)
      return fail({
        code: "DESK_DELIVERY",
        message: "Choose either --plain or --local.",
      });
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
        deliveryInfo(answers, deskPath),
        generateDeskFiles(deskPath, name, answers.tabs ?? [], answers),
        info(""),
        info("Open it from disk:"),
        info(`  ${path.join(deskPath, "index.html")}`),
        info(""),
      ]);
    });
  },
};

export default generator;
