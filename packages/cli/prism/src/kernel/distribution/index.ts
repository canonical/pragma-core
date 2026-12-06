/**
 * Distribution barrel — the data a command line is built from, and where it is
 * held while the program runs.
 */

export {
  distributionScopesTiers,
  installDistribution,
  installedDistribution,
} from "./registry.js";
export type {
  CreateDeclaration,
  DeclaredVocabulary,
  Distribution,
  DistributionConfig,
  DistributionGenerators,
  DistributionPack,
  DistributionPackage,
  EditorExtension,
  EmbeddedSnapshot,
  ExampleDeclaration,
  GeneratorBinding,
  GeneratorSurface,
  Orientation,
  PromptCliSyntax,
  RetiredFlag,
  VerbWording,
} from "./types.js";
