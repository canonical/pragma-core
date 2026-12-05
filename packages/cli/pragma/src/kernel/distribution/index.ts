/**
 * Distribution barrel — the data a command line is built from, and where it is
 * held while the program runs.
 */

export { installDistribution, installedDistribution } from "./registry.js";
export type {
  Distribution,
  DistributionConfig,
  DistributionPack,
} from "./types.js";
