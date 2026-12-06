/**
 * A project's own nouns, for `--help` and completion — read from a cache,
 * never by running the project's code.
 *
 * Help and completion read the static capabilities; dispatch merges the
 * stories a project config declares (`loadEffectiveModules`). So that help
 * and completion list a project's nouns too, without evaluating its config
 * (pressing TAB in an untrusted checkout must run none of its code), the
 * commands that already evaluate the config to do their work write what it
 * declared here, every time, and help and completion only read it:
 *
 * - WRITTEN by {@link writeProjectNouns}, from the evaluated result, on every
 *   command that evaluates the config; removed when evaluation fails.
 * - READ by {@link readProjectNouns} on help and completion. A miss shows the
 *   built-in and distribution nouns only.
 * - Never used by dispatch, which always evaluates.
 *
 * One file per config path and tool version, under the distribution's cache
 * folder (`project-nouns/`, mode 0700; files 0600). A read refuses a symlink,
 * validates every story as a pack definition, and drops (and deletes) the
 * whole file when any part is invalid. Display text is made safe when the
 * stories compile, as every story's is.
 *
 * COLLISIONS: a project noun never replaces a built-in command or a
 * distribution's noun. The commands that evaluate the config skip it with a
 * warning naming both; help and completion never offer it.
 */

import { createHash } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
  /** The stories it declared when a command last evaluated it. */
  readonly stories: readonly PackDefinition[];
  /** The prefixes it declared, for compiling those stories. */
  readonly prefixes: Readonly<Record<string, string>>;
  /** True when a config exists but no command has recorded its nouns yet. */
  readonly unrecorded?: true;
}

/** No project config: nothing to add. */
const NONE: ProjectNouns = { stories: [], prefixes: {} };

/** The cache file for a project config. */
function cacheFileFor(configPath: string): string {
  const key = createHash("sha256")
    .update(`${configPath}\u0000${VERSION}`)
    .digest("hex");
  return join(projectNounsCacheDir(), `${key}.json`);
}

/** Whether `path` exists and is a symlink. */
function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Record what a project config declared, from its evaluated result.
 *
 * @param configPath - The evaluated config file.
 * @param stories - The stories it declared that were kept (no collisions).
 * @param prefixes - The prefixes it declared.
 * @note Impure — writes the cache; best effort.
 */
export function writeProjectNouns(
  configPath: string,
  stories: readonly PackDefinition[],
  prefixes: Readonly<Record<string, string>>,
): void {
  const dir = projectNounsCacheDir();
  try {
    if (isSymlink(dir)) return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const file = cacheFileFor(configPath);
    if (isSymlink(file)) rmSync(file, { force: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ stories, prefixes }), { mode: 0o600 });
    renameSync(temp, file);
  } catch {
    // A read-only cache only costs help the project's nouns.
  }
}

/**
 * Forget what a project config declared — its evaluation failed, so help
 * must not keep listing what it used to declare.
 *
 * @param configPath - The config that failed to evaluate.
 * @note Impure — removes the cache file.
 */
export function forgetProjectNouns(configPath: string): void {
  try {
    rmSync(cacheFileFor(configPath), { force: true });
  } catch {
    // Non-fatal.
  }
}

/**
 * The nouns the project in `cwd` declared when a command last evaluated its
 * config. Reads the cache only: never evaluates the config.
 *
 * @param cwd - The directory the project config is found from.
 * @returns The project's recorded nouns, or none (`unrecorded` when a config
 *   exists that no command has evaluated yet).
 * @note Impure — reads the cache; deletes an invalid entry.
 */
export async function readProjectNouns(cwd: string): Promise<ProjectNouns> {
  const configPath = findProjectConfig(cwd);
  if (configPath === undefined) return NONE;
  const unrecorded: ProjectNouns = { ...NONE, configPath, unrecorded: true };
  const file = cacheFileFor(configPath);
  if (isSymlink(projectNounsCacheDir()) || isSymlink(file)) return unrecorded;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf-8"));
  } catch {
    return unrecorded;
  }
  const valid = await validated(raw);
  if (valid === undefined) {
    rmSync(file, { force: true });
    return unrecorded;
  }
  return { configPath, ...valid };
}

/** The entry's stories and prefixes when every part is valid. */
async function validated(
  raw: unknown,
): Promise<Pick<ProjectNouns, "stories" | "prefixes"> | undefined> {
  const entry = raw as { stories?: unknown; prefixes?: unknown };
  if (
    typeof raw !== "object" ||
    raw === null ||
    !Array.isArray(entry.stories) ||
    typeof entry.prefixes !== "object" ||
    entry.prefixes === null ||
    !Object.values(entry.prefixes).every((iri) => typeof iri === "string")
  ) {
    return undefined;
  }
  const { parsePackDefinition } = await import("./schema.js");
  try {
    return {
      stories: entry.stories.map((story) =>
        parsePackDefinition(story, "the project-nouns cache"),
      ),
      prefixes: entry.prefixes as Record<string, string>,
    };
  } catch {
    return undefined;
  }
}

/**
 * The static capabilities with the project's nouns compiled in. A project
 * noun that a built-in command or a distribution's noun already holds is
 * skipped: help and completion never offer it.
 *
 * @param staticModules - The program's own capabilities.
 * @param nouns - The project's recorded nouns.
 * @returns The modules help and completion read.
 */
export function projectModules(
  staticModules: readonly CapabilityModule[],
  nouns: ProjectNouns,
): readonly CapabilityModule[] {
  const held = new Set(staticModules.map((module) => module.name));
  const kept = nouns.stories.filter((story) => !held.has(story.noun));
  if (kept.length === 0) return staticModules;
  const declared = new Map(kept.map((story) => [story.noun, story]));
  const lookups: NounLookups = (noun) => {
    if (declared.has(noun)) return declared.get(noun)?.lookup;
    const shipped = staticModules.find((module) => module.name === noun);
    return shipped && storyOf(shipped)?.definition.lookup;
  };
  const compiled = kept.flatMap((story) => {
    try {
      return [
        compileStoryModule(
          story,
          { label: "config", origin: "config" },
          nouns.prefixes,
          lookups,
        ),
      ];
    } catch {
      // A story that no longer compiles is left to dispatch to report.
      return [];
    }
  });
  return [...staticModules, ...compiled];
}
