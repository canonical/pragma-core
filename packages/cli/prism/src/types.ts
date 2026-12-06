/**
 * Cross-cutting type re-exports for the public barrel.
 *
 * The kernel keeps its authoritative type definitions co-located with the
 * modules that own them (spec grammar, config, error, runtime); this file is
 * the single import hop the types-only `index.ts` barrel re-exports from, so
 * the public surface never reaches into deep module paths. It grows one
 * section per PR as each kernel layer lands.
 */

export type { DetailLevel, OutputFormat } from "./constants.js";
// — Config authoring ————————————————————————————————————————————————————————
export type {
  Channel,
  PackDeclaration,
  PackSource,
  ResolvedConfig,
} from "./kernel/config/types.js";
// — Distribution authoring ——————————————————————————————————————————————————
export type {
  CheckDeclaration,
  Checker,
  CheckerFinding,
  CheckerReport,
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
} from "./kernel/distribution/types.js";
// — Error model —————————————————————————————————————————————————————————————
export type {
  ErrorCode,
  ErrorData,
  ErrorPayload,
  Recovery,
} from "./kernel/error/types.js";
// — Spec grammar ———————————————————————————————————————————————————————————
export type { PackDefinition } from "./kernel/packs/types.js";
// — Render / envelope ———————————————————————————————————————————————————————
export type {
  ErrorEnvelope,
  SuccessEnvelope,
} from "./kernel/render/envelope.js";
export type {
  Capability,
  CapabilityModule,
  DisclosureSpec,
  Example,
  Formatters,
  McpAnnotations,
  ParamComplete,
  ParamSpec,
  VerbSpec,
} from "./kernel/spec/types.js";
