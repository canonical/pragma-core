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

/**
 * Install the distribution the program runs as.
 *
 * Installing again replaces it. Only a test does that, to run the kernel
 * under another distribution, and it must do so before it imports any module
 * that reads identity at load.
 *
 * @param distribution - The distribution's data.
 * @note Impure — sets module state.
 */
export function installDistribution(distribution: Distribution): void {
  installed = distribution;
}

/**
 * Whether the installed distribution scopes any noun by tier — one of its
 * declared stories carries a `tierScope`. Tier is then a setting worth
 * showing; for a distribution without one it is a setting that does nothing.
 *
 * @returns `true` when a declared story declares tier scoping.
 */
export function distributionScopesTiers(): boolean {
  return (installedDistribution().config.packs ?? []).some(
    (pack) =>
      typeof pack !== "string" &&
      (pack.stories ?? []).some(
        (story: PackDefinition) => story.tierScope !== undefined,
      ),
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
  return installed;
}
