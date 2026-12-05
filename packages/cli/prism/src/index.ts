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
  ErrorEnvelope,
  ErrorPayload,
  Example,
  ExampleDeclaration,
  Formatters,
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
  Recovery,
  SuccessEnvelope,
  VerbSpec,
  VerbWording,
} from "./types.js";
