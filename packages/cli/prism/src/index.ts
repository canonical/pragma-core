/**
 * Public, types-only API surface for `@canonical/prism-cli`.
 *
 * Per the tool-ts convention this barrel exports types only — no runtime
 * values cross the package boundary. Consumers (and the surface emitter's
 * golden) depend on the grammar and cross-cutting shapes, never on internal
 * command builders, projectors, or infrastructure.
 *
 * @module
 */

export type {
  Capability,
  CapabilityModule,
  Channel,
  CreateDeclaration,
  DeclaredVocabulary,
  DetailLevel,
  DisclosureSpec,
  Distribution,
  DistributionConfig,
  DistributionGenerators,
  DistributionPack,
  DistributionPackage,
  EditorExtension,
  EmbeddedSnapshot,
  ErrorCode,
  ErrorEnvelope,
  ErrorPayload,
  Example,
  ExampleDeclaration,
  Formatters,
  GeneratorBinding,
  GeneratorSurface,
  McpAnnotations,
  Orientation,
  OutputFormat,
  PackDeclaration,
  PackDefinition,
  PackSource,
  ParamComplete,
  ParamSpec,
  PragmaConfig,
  PragmaErrorData,
  PromptCliSyntax,
  Recovery,
  RetiredFlag,
  SuccessEnvelope,
  VerbSpec,
  VerbWording,
} from "./types.js";
