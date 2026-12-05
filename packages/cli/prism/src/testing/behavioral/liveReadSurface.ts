/**
 * The live read-noun surface, parameterized (R2 discipline).
 *
 * Every B-tier test in this directory drives its assertions over THIS —
 * never a noun list copied from the plan. It cross-references
 * `emitSurface(capabilities)` (the authoritative "what's live, what's hidden,
 * what's MCP-exposed" projection) against the raw `capabilities` array (for
 * the runnable `VerbSpec`), so the derived lists below automatically grow as
 * PR5/6/7 add nouns — nothing here names a specific noun.
 */

import { capabilities } from "../../capabilities/index.js";
import { compileStoryModule } from "../../kernel/packs/compile.js";
import { distributionSource } from "../../kernel/packs/types.js";
import { verbKey } from "../../kernel/packs/uniqueness.js";
import { DEFAULT_PREFIX_MAP } from "../../kernel/render/prefixes.js";
import { emitSurface } from "../../kernel/spec/emitSurface.js";
import type { CapabilityModule, VerbSpec } from "../../kernel/spec/types.js";
import { dishPack } from "../fixtures/packs/kitchen.js";

/** One live, non-hidden verb: its emitted facts plus the runnable spec. */
export interface LiveVerb {
  readonly noun: string;
  /** The verb label (`emitSurface`'s `v` — the noun itself for a self-verb). */
  readonly verb: string;
  /** The MCP tool name, or `false` when withheld from MCP. */
  readonly tool: string | false;
  readonly needsStore: boolean;
  readonly mutates: boolean;
  readonly spec: VerbSpec;
}

function buildLiveVerbs(
  modules: readonly CapabilityModule[],
): readonly LiveVerb[] {
  const specByKey = new Map<string, VerbSpec>();
  for (const module of modules) {
    for (const verb of module.verbs) {
      if (verb.hidden) continue;
      specByKey.set(verbKey(verb.path), verb);
    }
  }

  const emitted = emitSurface(modules);
  const live: LiveVerb[] = [];
  for (const [noun, { verbs }] of Object.entries(emitted.nouns)) {
    for (const entry of verbs) {
      const key = entry.v === noun ? noun : `${noun} ${entry.v}`;
      const spec = specByKey.get(key);
      if (!spec) continue; // Should not happen — emission mirrors the registry.
      live.push({
        noun,
        verb: entry.v,
        tool: entry.mcp ?? false,
        needsStore: entry.needsStore === true,
        mutates: entry.mutates === true,
        spec,
      });
    }
  }
  return live;
}

/** The live read surface of a module set: every verb, and its read lookups and lists. */
export interface ReadSurface {
  /** Every live, non-hidden verb. */
  readonly liveVerbs: readonly LiveVerb[];
  /**
   * Read nouns' `lookup` verbs, MCP-exposed, store-backed — restricted to the
   * PACK-lookup contract (a variadic `<name...>` positional), which the B-tier
   * list→lookup→batch suites drive uniformly. The one bespoke single-name
   * lookup left (`prompt_lookup`) has its own tests, so it is excluded here
   * structurally (by param shape, not by naming the noun — R2).
   */
  readonly lookupVerbs: readonly LiveVerb[];
  /** Read nouns' `list` verbs, MCP-exposed, store-backed. */
  readonly listVerbs: readonly LiveVerb[];
}

/**
 * The read surface of a module set.
 *
 * @param modules - The capability modules to project.
 * @returns Its live verbs, read lookups and read lists.
 */
export function readSurfaceOf(
  modules: readonly CapabilityModule[],
): ReadSurface {
  const live = buildLiveVerbs(modules);
  return {
    liveVerbs: live,
    lookupVerbs: live.filter(
      (v) =>
        v.verb === "lookup" &&
        v.tool !== false &&
        v.needsStore &&
        !v.mutates &&
        v.spec.params.some((p) => p.positional && p.kind === "string[]"),
    ),
    listVerbs: live.filter(
      (v) =>
        v.verb === "list" && v.tool !== false && v.needsStore && !v.mutates,
    ),
  };
}

const installed = readSurfaceOf(capabilities);

/** Every live, non-hidden verb across the whole capability catalog. */
export const liveVerbs: readonly LiveVerb[] = installed.liveVerbs;

/** Read nouns' pack `lookup` verbs (see {@link ReadSurface.lookupVerbs}). */
export const lookupVerbs: readonly LiveVerb[] = installed.lookupVerbs;

/** Read nouns' `list` verbs, MCP-exposed, store-backed. */
export const listVerbs: readonly LiveVerb[] = installed.listVerbs;

/**
 * The installed capabilities plus the kitchen's `dish` noun
 * (`fixtures/packs/kitchen.ts`), compiled through the same door a declared
 * story takes. The example distribution's own noun declares only a list and a
 * lookup; `dish` declares every part of the read grammar the parameterized
 * suites sweep (graph-read filter vocabulary, search, empty recovery, an extra
 * verb, expanded relations, a disclosure ladder, a sample), so those sweeps
 * cover each part. Boot it over `KITCHEN_TTL`, which carries the recipes too.
 */
export const KITCHEN_MODULES: readonly CapabilityModule[] = [
  ...capabilities,
  compileStoryModule(
    dishPack,
    distributionSource("kitchen.ts"),
    DEFAULT_PREFIX_MAP,
  ),
];

/** The read surface of {@link KITCHEN_MODULES}. */
export const kitchenSurface: ReadSurface = readSurfaceOf(KITCHEN_MODULES);
