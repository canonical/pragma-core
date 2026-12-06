/**
 * `@canonical/prism-cli/build` — what a distribution's build scripts need:
 * building a graph pack from its declared sources (the same pipeline
 * `sources update` runs), projecting its generators into the committed
 * generator surface, and emitting its command reference.
 *
 * A distribution installs itself (`installDistribution` from
 * `@canonical/prism-cli/run`) before importing it: the program modules it
 * re-exports read the installed distribution at load.
 */

export { declaredStories } from "../capabilities/distribution.js";
export { capabilities } from "../capabilities/index.js";
export { buildPackPrefixes } from "../capabilities/sources/runUpdate.js";
export { VERSION } from "../constants.js";
export { default as distributionDefaults } from "../kernel/config/defaults.js";
export type { PackDeclaration } from "../kernel/config/types.js";
export type {
  PackFilter,
  PackList,
} from "../kernel/packs/types.js";
export { bootRuntime } from "../kernel/runtime/boot.js";
export { buildPack } from "../kernel/runtime/graphpack/build.js";
export {
  DATA_FILE,
  INDEX_FILE,
  MANIFEST_FILE,
  SCHEMA_FILE,
  STORIES_FILE,
} from "../kernel/runtime/graphpack/types.js";
export { headCommit } from "../kernel/runtime/refs/gitOps.js";
export { parsePackDeclaration } from "../kernel/runtime/refs/parseRef.js";
export {
  detectPrefixClashes,
  resolvePackage,
} from "../kernel/runtime/refs/resolve.js";
export { emitReference } from "../kernel/spec/emitReference.js";
export {
  checkModeFromEnv,
  projectGeneratorSurface,
  writeGeneratorSurface,
} from "./generatorSurface.js";
