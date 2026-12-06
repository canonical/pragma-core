/**
 * The example distribution's `create` noun: two tiny generators defined here,
 * bound the way a distribution binds its own, so prism's tests exercise every
 * part of a declaration — a choice between leaves, a jailed output path, a
 * path under a per-answer root, a refused answer and a retired flag — without
 * depending on any real generator package. Their projection is built once per
 * run by `snapshot.globalSetup.ts`, as a distribution's build commits it.
 */

import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type {
  GeneratorDefinition,
  PromptDefinition,
} from "@canonical/summon-core";
import { debug, info, mkdir, sequence_, writeFile } from "@canonical/task";
import type {
  GeneratorSurface,
  GeneratorsDeclaration,
} from "../../../kernel/distribution/types.js";
import { SNAPSHOT_DIR_ENV } from "./snapshot.js";

/** The file the built projection is written to, in the snapshot directory. */
export const GENERATOR_SURFACE_FILE = "generators.json";

/** Refuse a path that leaves the workspace, as every path prompt must. */
const validatePath = (value: unknown): true | string =>
  typeof value === "string" &&
  value.length > 0 &&
  !isAbsolute(value) &&
  !value.split(/[/\\]/).includes("..")
    ? true
    : "must be a relative path inside the workspace";

/** The prompts a note asks; `shout` only on the fancy one. */
const notePrompts = (fancy: boolean): PromptDefinition[] => [
  {
    name: "notePath",
    message: "Where should the note go?",
    type: "text",
    positional: true,
    validate: validatePath,
  },
  {
    name: "title",
    message: "Title?",
    type: "text",
    default: "Untitled",
  },
  ...(fancy
    ? [
        {
          name: "shout",
          message: "Shout the title?",
          type: "confirm",
          default: false,
        } as PromptDefinition,
        {
          name: "exclaim",
          message: "End the title with an exclamation mark?",
          type: "confirm",
          default: false,
          when: (answers: Record<string, unknown>) => answers.shout === true,
        } as PromptDefinition,
      ]
    : []),
];

/** A note: one Markdown file, plain or fancy, logged at info and debug. */
const note = (style: "plain" | "fancy"): GeneratorDefinition => ({
  meta: {
    name: `note/${style}`,
    displayName: "@example/notes",
    description: `Write a ${style} note`,
    version: "1.0.0",
  },
  prompts: notePrompts(style === "fancy"),
  generate: (answers) => {
    const title = String(answers.title ?? "Untitled");
    const loud = answers.shout === true ? title.toUpperCase() : title;
    const heading = answers.exclaim === true ? `${loud}!` : loud;
    return sequence_([
      info(`Writing a ${style} note: ${String(answers.notePath)}`),
      mkdir(String(answers.notePath)),
      debug("Writing the note file"),
      writeFile(
        join(String(answers.notePath), "NOTE.md"),
        `# ${heading}\n\n${style === "fancy" ? "*fancy*\n" : ""}`,
      ),
    ]);
  },
});

/**
 * A card: one file named by its path, beneath the root its kind picks; two of
 * its prompts sit in their own help group.
 */
const card: GeneratorDefinition = {
  meta: {
    name: "card",
    displayName: "@example/notes",
    description: "Write a card",
    version: "1.0.0",
  },
  prompts: [
    {
      name: "cardPath",
      message: "Card name (two segments)?",
      type: "text",
      default: "menus/today",
      positional: true,
      validate: (value: unknown) =>
        typeof value === "string" && /^[a-z]+\/[a-z]+$/.test(value)
          ? true
          : "must be two lowercase segments, like menus/brunch",
    },
    {
      name: "kind",
      message: "Kind?",
      type: "select",
      default: "small",
      choices: [
        { label: "Small", value: "small" },
        { label: "Big", value: "big" },
      ],
    },
    {
      name: "style",
      message: "Card style?",
      type: "select",
      default: "plain",
      group: "Looks",
      choices: [
        { label: "Plain", value: "plain" },
        { label: "Bold", value: "bold" },
      ],
    },
    {
      name: "tags",
      message: "Tags?",
      type: "multiselect",
      default: [],
      group: "Looks",
      choices: [
        { label: "Urgent", value: "urgent" },
        { label: "Later", value: "later" },
      ],
    },
    {
      name: "stamp",
      message: "Stamp the card with its kind?",
      type: "confirm",
      default: true,
    },
  ],
  generate: (answers) => {
    const root = answers.kind === "big" ? "cards/big" : "cards";
    return writeFile(
      join(root, `${String(answers.cardPath)}.card`),
      `${[
        answers.style === "bold"
          ? String(answers.cardPath).toUpperCase()
          : String(answers.cardPath),
        ...(answers.stamp === false
          ? []
          : [`(${String(answers.kind ?? "small")})`]),
        ...(Array.isArray(answers.tags) ? answers.tags.map(String) : []),
      ].join(" ")}\n`,
    );
  },
};

/** The example's generators, by command path. */
const GENERATORS: Readonly<Record<string, GeneratorDefinition>> = {
  "note/plain": note("plain"),
  "note/fancy": note("fancy"),
  card,
};

export const exampleGenerators: GeneratorsDeclaration = {
  summary: "Write notes and cards",
  bindings: [
    {
      noun: "note",
      paths: ["note/plain", "note/fancy"],
      summary: "Write a plain or fancy note.",
      useWhen: "when asked to jot a note down",
      example: { style: "plain", notePath: "notes/today" },
      examples: [
        { args: "create note plain notes/today", note: "a plain note" },
        { args: "create note fancy notes/today --shout" },
      ],
      choice: { name: "style", doc: "Note style — the tree segment." },
      output: { param: "notePath" },
      refuse: [
        {
          path: "note/plain",
          param: "shout",
          message:
            "A plain note cannot shout. The --shout option is fancy-only.",
        },
      ],
    },
    {
      noun: "card",
      paths: ["card"],
      summary: "Write a card beneath its kind's root.",
      useWhen: "when asked to make a card",
      example: { cardPath: "menus/brunch" },
      examples: [{ args: "create card menus/brunch --kind big" }],
      output: {
        param: "cardPath",
        under: {
          param: "kind",
          roots: { big: "cards/big" },
          otherwise: "cards",
        },
      },
    },
  ],
  retired: [
    {
      noun: "note",
      flag: "--style",
      reason: "the style is now a path segment",
      replacement: "create note <plain|fancy> [note-path]",
    },
  ],
};

/**
 * Load the example's generators, by command path.
 *
 * @returns The two example generators, under their three paths.
 */
export async function loadExampleGenerators(): Promise<
  Readonly<Record<string, GeneratorDefinition>>
> {
  return GENERATORS;
}

/**
 * The projection built for this run, or `undefined` outside a test run.
 *
 * @returns The example's generator surface.
 * @note Impure — reads the built projection.
 */
export function exampleGeneratorSurface(): GeneratorSurface | undefined {
  const dir = process.env[SNAPSHOT_DIR_ENV];
  if (dir === undefined) return undefined;
  return JSON.parse(
    readFileSync(join(dir, GENERATOR_SURFACE_FILE), "utf-8"),
  ) as GeneratorSurface;
}
