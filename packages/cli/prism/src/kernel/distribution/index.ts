/**
 * Distribution barrel — the data a command line is built from, and where it is
 * held while the program runs.
 */

export { packageRoot } from "./packageRoot.js";
export {
  distributionScopesTiers,
  installDistribution,
  installedDistribution,
} from "./registry.js";
export type {
  CheckDeclaration,
  Checker,
  CheckerFinding,
  CheckerSource,
  DeclaredVocabulary,
  Distribution,
  DistributionConfig,
  DistributionPack,
  DistributionPackage,
  EditorExtension,
  EmbeddedSnapshot,
  ExampleDeclaration,
  GeneratorBinding,
  GeneratorSurface,
  GeneratorsDeclaration,
  Orientation,
  PromptCliSyntax,
  RetiredFlag,
  VerbWording,
} from "./types.js";
