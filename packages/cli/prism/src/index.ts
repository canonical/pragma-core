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
  CheckDeclaration,
  Checker,
  CheckerFinding,
  CheckerReport,
  DeclaredVocabulary,
  DetailLevel,
  DisclosureSpec,
  Distribution,
  DistributionConfig,
  DistributionPack,
  DistributionPackage,
  EditorExtension,
  EmbeddedSnapshot,
  ErrorCode,
  ErrorData,
  ErrorEnvelope,
  ErrorPayload,
  Example,
  ExampleDeclaration,
  Formatters,
  GeneratorBinding,
  GeneratorSurface,
  GeneratorsDeclaration,
  McpAnnotations,
  Orientation,
  OutputFormat,
  PackDeclaration,
  PackDefinition,
  PackSource,
  ParamComplete,
  ParamSpec,
  PromptCliSyntax,
  Recovery,
  ResolvedConfig,
  RetiredFlag,
  SuccessEnvelope,
  VerbSpec,
  VerbWording,
} from "./types.js";
