/**
 * A project's own nouns, for `--help` and completion.
 *
 * Dispatch merges the stories a project config declares into the command tree
 * (`loadEffectiveModules`); help and completion read the static capabilities,
 * so without this a project's own nouns were absent from both. Evaluating the
 * config on every `--help` and `__complete` would cost the config's evaluation
 * each time, so the parsed stories are cached under the distribution's cache
 * folder, keyed by the config file's CONTENT and the tool version: a hit costs
 * one read and one hash, and an edit or an upgrade misses.
 *
 * The cache holds parsed story data only, never code. A miss evaluates the
 * config through `evaluateProjectConfig`, exactly as any command that reads
 * config already does, and nothing else is executed. A config that fails to
 * load leaves help working without the project's nouns, and says why.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../../constants.js";
import { findProjectConfig } from "../config/findProjectConfig.js";
import { projectNounsCacheDir } from "../runtime/paths.js";
import type { CapabilityModule } from "../spec/types.js";
import { compileStoryModule, storyOf } from "./compile.js";
import type { NounLookups, PackDefinition } from "./types.js";

/** What help and completion know of a project's own nouns. */
export interface ProjectNouns {
  /** The project config file, or `undefined` when there is none. */
  readonly configPath?: string;
  /** The stories it declares, strongest tier last-wins, by noun. */
  readonly stories: readonly PackDefinition[];
  /** The prefixes it declares, for compiling those stories. */
  readonly prefixes: Readonly<Record<string, string>>;
  /** Why its nouns are absent, when its config could not be read. */
  readonly problem?: string;
}

/** No project config: nothing to add. */
const NONE: ProjectNouns = { stories: [], prefixes: {} };

/** The cache file for a config's content. */
function cachePath(source: Buffer): string {
  const key = createHash("sha256")
    .update(source)
    .update(`\u0000${VERSION}`)
    .digest("hex");
  return join(projectNounsCacheDir(), `${key}.json`);
}

/** Best-effort atomic write; a read-only cache only costs the next miss. */
function writeCache(path: string, nouns: ProjectNouns): void {
  try {
    mkdirSync(projectNounsCacheDir(), { recursive: true });
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(
      temp,
      JSON.stringify({ stories: nouns.stories, prefixes: nouns.prefixes }),
    );
    renameSync(temp, path);
  } catch {
    // Non-fatal.
  }
}

/**
 * Evaluate the config and parse its stories, on a cache miss.
 *
 * @throws PragmaError when the config does not load or a story is invalid.
 */
async function evaluate(configPath: string): Promise<ProjectNouns> {
  const [{ evaluateProjectConfig }, { parsePackDefinition }] =
    await Promise.all([
      import("../config/evaluateProjectConfig.js"),
      import("./schema.js"),
    ]);
  const raw = await evaluateProjectConfig(configPath);
  const declared = [
    ...(raw.packs ?? []).flatMap((pack) =>
      typeof pack === "string" ? [] : (pack.stories ?? []),
    ),
    ...(raw.stories ?? []),
  ];
  const byNoun = new Map<string, PackDefinition>();
  for (const story of declared) {
    const definition = parsePackDefinition(story, "config");
    byNoun.set(definition.noun, definition);
  }
  return {
    configPath,
    stories: [...byNoun.values()],
    prefixes: raw.prefixes ?? {},
  };
}

/**
 * The nouns the project in `cwd` declares, from the cache when it is current.
 *
 * @param cwd - The directory the project config is found from.
 * @returns The project's nouns; `problem` set when its config failed to load.
 * @note Impure — reads the config and the cache, may evaluate the config and
 *   write the cache.
 */
export async function readProjectNouns(cwd: string): Promise<ProjectNouns> {
  const configPath = findProjectConfig(cwd);
  if (configPath === undefined) return NONE;
  let source: Buffer;
  try {
    source = readFileSync(configPath);
  } catch (error) {
    return { ...NONE, configPath, problem: messageOf(error) };
  }
  const path = cachePath(source);
  try {
    const cached = JSON.parse(readFileSync(path, "utf-8")) as ProjectNouns;
    return { ...cached, configPath };
  } catch {
    // A miss (or an unreadable entry): evaluate below.
  }
  try {
    const nouns = await evaluate(configPath);
    writeCache(path, nouns);
    return nouns;
  } catch (error) {
    return { ...NONE, configPath, problem: messageOf(error) };
  }
}

/** A thrown value's message. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The static capabilities with the project's nouns compiled in: a project
 * story replaces the shipped story of its noun, and is otherwise appended.
 *
 * @param staticModules - The program's own capabilities.
 * @param nouns - The project's nouns.
 * @returns The modules help and completion read.
 * @throws PragmaError when a story claims a built-in noun or does not compile.
 */
export function projectModules(
  staticModules: readonly CapabilityModule[],
  nouns: ProjectNouns,
): readonly CapabilityModule[] {
  if (nouns.stories.length === 0) return staticModules;
  const declared = new Map(nouns.stories.map((story) => [story.noun, story]));
  const lookups: NounLookups = (noun) => {
    if (declared.has(noun)) return declared.get(noun)?.lookup;
    const shipped = staticModules.find((module) => module.name === noun);
    return shipped && storyOf(shipped)?.definition.lookup;
  };
  const builtIn = new Set(
    staticModules
      .filter((module) => !module.story)
      .map((module) => module.name),
  );
  const compiled = nouns.stories.map((story) => {
    if (builtIn.has(story.noun)) {
      throw new Error(
        `the story noun "${story.noun}" collides with a built-in command.`,
      );
    }
    return compileStoryModule(
      story,
      { label: "config", origin: "config" },
      nouns.prefixes,
      lookups,
    );
  });
  return [
    ...staticModules.filter((module) => !declared.has(module.name)),
    ...compiled,
  ];
}
