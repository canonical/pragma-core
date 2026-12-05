/**
 * Distribution barrel — the data a command line is built from, and where it is
 * held while the program runs.
 */

export { installDistribution, installedDistribution } from "./registry.js";
export type {
  DeclaredVocabulary,
  Distribution,
  DistributionConfig,
  DistributionPack,
  DistributionPackage,
  EditorExtension,
  EmbeddedSnapshot,
  ExampleDeclaration,
  Orientation,
  VerbWording,
} from "./types.js";
