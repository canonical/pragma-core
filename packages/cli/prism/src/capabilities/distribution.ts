/**
 * The distribution's own read stories, compiled at module load.
 *
 * The installed distribution declares them on the packs that supply them; this is the ONE
 * place those declarations become capabilities. They come through the SAME door
 * a third-party story does — {@link compileStoryModule} — so the mechanism the CLI
 * offers forks is the mechanism the CLI itself runs on.
 *
 * They are compiled STATICALLY rather than merged at dispatch on purpose: the
 * `--help` / `__complete` fast paths read the static capability set, and
 * `surface/surface.v2.json` freezes the emitted surface, so a noun that only
 * arrived at dispatch would vanish from help and completion on a fresh install.
 * That is affordable because this module is zod-free and pure — the
 * distribution is inert data and the compiler builds specs without touching the
 * store.
 *
 * Config- and package-declared stories still OVERRIDE these at dispatch; the
 * `story` marker on each module is what tells `assembleEffectiveModules` which
 * modules may be replaced.
 */

import { BIN_NAME } from "../constants.js";
import { installedDistribution } from "../kernel/distribution/registry.js";
import type { VerbWording } from "../kernel/distribution/types.js";
import { compileStoryModule } from "../kernel/packs/compile.js";
import {
  distributionSource,
  type NounLookups,
  type PackDefinition,
} from "../kernel/packs/types.js";
import { DEFAULT_PREFIX_MAP } from "../kernel/render/index.js";
import type { CapabilityModule, VerbSpec } from "../kernel/spec/index.js";

const { config, configFile } = installedDistribution();

/** The read stories the distribution declares on its packs, by noun. */
export const declaredStories: ReadonlyMap<string, PackDefinition> = new Map(
  (config.packs ?? [])
    .flatMap((pack) => (typeof pack === "string" ? [] : (pack.stories ?? [])))
    .map((story): readonly [string, PackDefinition] => [story.noun, story]),
);

/** The lookup each declared noun resolves names through, for a filter naming it. */
export const declaredLookups: NounLookups = (noun) =>
  declaredStories.get(noun)?.lookup;

/**
 * Those stories compiled to capability modules, by noun.
 *
 * `capabilities/index.ts` appends every module no authored one claims — and
 * since L-OPEN-9 that is every one of them: no data noun is authored, so a
 * declared story IS the whole noun. `distribution.test.ts` holds that shut by
 * asserting each registered module's verbs deep-equal its compiled story's.
 */
export const storyModules: ReadonlyMap<string, CapabilityModule> = new Map(
  [...declaredStories].map(([noun, story]) => [
    noun,
    compileStoryModule(
      story,
      distributionSource(configFile),
      DEFAULT_PREFIX_MAP,
      declaredLookups,
    ),
  ]),
);

/**
 * Put the distribution's wording on one verb: the fields it declares replace
 * the kernel's neutral ones, and its examples are spelled with the binary name.
 */
function wordVerb(verb: VerbSpec, wording: VerbWording | undefined): VerbSpec {
  if (wording === undefined) return verb;
  const { examples, ...text } = wording;
  return {
    ...verb,
    ...text,
    ...(examples === undefined
      ? {}
      : {
          examples: examples.map(({ args, note }) => ({
            cmd: `${BIN_NAME} ${args}`,
            ...(note === undefined ? {} : { note }),
          })),
        }),
  };
}

/**
 * The kernel's own modules, worded for this distribution
 * (`DistributionConfig.verbs`, keyed by verb path). A module none of whose
 * verbs is worded is returned as it is.
 *
 * @param modules - The authored modules.
 * @returns The same modules, their verbs carrying the distribution's wording.
 */
export function wordModules(
  modules: readonly CapabilityModule[],
): readonly CapabilityModule[] {
  const wording = config.verbs ?? {};
  return modules.map((module) =>
    module.verbs.some((verb) => verb.path.join(" ") in wording)
      ? {
          ...module,
          verbs: module.verbs.map((verb) =>
            wordVerb(verb, wording[verb.path.join(" ")]),
          ),
        }
      : module,
  );
}
