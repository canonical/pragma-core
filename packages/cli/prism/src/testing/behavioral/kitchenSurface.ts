/**
 * The kitchen read surface the parameterized behavioral suites sweep: the
 * installed capabilities plus the kitchen's `dish` noun. Test-only — it rests
 * on the kitchen fixture, which the published testing entry does not carry.
 */

import { capabilities } from "../../capabilities/index.js";
import { compileStoryModule } from "../../kernel/packs/compile.js";
import { distributionSource } from "../../kernel/packs/types.js";
import { DEFAULT_PREFIX_MAP } from "../../kernel/render/prefixes.js";
import type { CapabilityModule } from "../../kernel/spec/types.js";
import { dishPack } from "../fixtures/packs/kitchen.js";
import { type ReadSurface, readSurfaceOf } from "./liveReadSurface.js";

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
