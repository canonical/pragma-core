/**
 * The one place a distribution is held while the program runs.
 *
 * The entry file installs its distribution FIRST, then dynamically imports the
 * program (`run.ts`). Modules that project identity at load time —
 * `constants.ts`, the prefix map, the vocabulary, the compiled stories — read
 * it here, so the eighty-odd modules that import `constants.ts` need no
 * parameter threaded through them, and the storeless `--help`/`__complete`
 * paths keep reading plain values.
 *
 * The order is the contract: a module that reads the distribution at load sees
 * whichever one was installed when it was first imported. Reading before any
 * install is a build defect, so it throws rather than inventing a default.
 *
 * INERT. This module imports types only, so it can sit on every fast path.
 */

import type { PackDefinition } from "../packs/types.js";
import type { Distribution } from "./types.js";

let installed: Distribution | undefined;

/** The stories the current project declares, as help and completion read them. */
let projectStories: readonly PackDefinition[] = [];

/** Whether a module has read the installed distribution yet. */
let read = false;

/**
 * Install the distribution the program runs as.
 *
 * Installing again replaces it — only until a module has read it. Only a test
 * does that, to run the kernel under another distribution, before it imports
 * any module that reads identity at load (or on a fresh module instance).
 *
 * @param distribution - The distribution's data.
 * @throws Error when a different distribution is installed after the
 *   installed one was read: modules that read it at load would keep the old
 *   one, and the program would run as two distributions at once.
 * @note Impure — sets module state.
 */
export function installDistribution(distribution: Distribution): void {
  if (read && installed !== distribution) {
    throw new Error(
      `The distribution "${installed?.config.name}" was already read; "${distribution.config.name}" cannot replace it. Install the distribution before the program loads.`,
    );
  }
  installed = distribution;
}

/**
 * Record the stories the current project's config declares, before the
 * program loads, so what reads them at load (the tier setting) sees them.
 *
 * @param stories - The project's stories.
 * @note Impure — sets module state.
 */
export function installProjectStories(
  stories: readonly PackDefinition[],
): void {
  projectStories = stories;
}

/**
 * Whether any noun is scoped by tier — one of the distribution's declared
 * stories, or one of the current project's, carries a `tierScope`. Tier is
 * then a setting worth showing; elsewhere it is a setting that does nothing.
 *
 * @returns `true` when a declared story declares tier scoping.
 */
export function distributionScopesTiers(): boolean {
  return (
    projectStories.some((story) => story.tierScope !== undefined) ||
    (installedDistribution().config.packs ?? []).some(
      (pack) =>
        typeof pack !== "string" &&
        (pack.stories ?? []).some(
          (story: PackDefinition) => story.tierScope !== undefined,
        ),
    )
  );
}

/**
 * The installed distribution.
 *
 * @returns The distribution the entry file installed.
 * @throws Error when no distribution has been installed — a module was
 *   imported before the entry file handed its data over.
 */
export function installedDistribution(): Distribution {
  if (installed === undefined) {
    throw new Error(
      "No distribution is installed. The entry file installs one with `run(distribution)` before the program loads.",
    );
  }
  read = true;
  return installed;
}
