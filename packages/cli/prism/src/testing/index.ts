/**
 * `@canonical/prism-cli/testing` — what a distribution's own test suite needs
 * to test its data through the program: the helpers that run the command
 * line and the MCP server in process and as a subprocess, the eval harness
 * and the stable eval cases, and the program modules those tests read.
 *
 * Unstable by design: it tracks what distributions' suites use, and it may
 * change with any release. A distribution installs itself (`installDistribution`
 * from `@canonical/prism-cli/run`) before importing it.
 */

export { projectGeneratorSurface } from "../build/generatorSurface.js";
export { CONVENTIONS } from "../capabilities/capabilities/catalog.js";
export { collectColophon } from "../capabilities/colophon/collectColophon.js";
export { colophonFormatters } from "../capabilities/colophon/colophon.render.js";
export { colophonModule } from "../capabilities/colophon/index.js";
export type { ColophonData } from "../capabilities/colophon/types.js";
export { configModule } from "../capabilities/config/index.js";
export {
  bindingOf,
  CREATE_BINDINGS,
  CREATE_SURFACE,
} from "../capabilities/create/constants.js";
export {
  createVerbs,
  isModuleNotFound,
} from "../capabilities/create/create.verb.js";
export {
  declarativeDoc,
  generatorToParams,
  promptToParam,
} from "../capabilities/create/generatorToVerbSpec.js";
export { createModule } from "../capabilities/create/index.js";
export {
  explicitLeafAnswers,
  leafVerb,
  resolveCreateMode,
  topicTree,
} from "../capabilities/create/mount.js";
export { pickGenerator } from "../capabilities/create/pickGenerator.js";
export {
  declaredLookups,
  declaredStories,
  storyModules,
} from "../capabilities/distribution.js";
export { checkPackageRefs } from "../capabilities/doctor/checks/checkPackageRefs.js";
export { scopedChecks } from "../capabilities/doctor/checks/targetHealth.js";
export type {
  ConnectPath,
  ConnectResult,
} from "../capabilities/graph/connect.types.js";
export { graphModule } from "../capabilities/graph/index.js";
export { graphQueryVerb } from "../capabilities/graph/query.verb.js";
export { relationIndex } from "../capabilities/graph/relationIndex.js";
export { capabilities } from "../capabilities/index.js";
export { infoModule } from "../capabilities/info/index.js";
export {
  ontologyListVerb,
  ontologyLookupVerb,
} from "../capabilities/ontology/verbs.js";
export { promptListVerb } from "../capabilities/prompt/verbs.js";
export {
  buildResourceList,
  collectListable,
  completionWeights,
  rankUriCompletions,
} from "../capabilities/resources/provider.js";
export {
  composeSkills,
  detectSkills,
  staleSkillLinks,
} from "../capabilities/setup/operations/setupSkills.js";
export {
  bundledSkillsDir,
  discoverSkills,
  globalSkillRoots,
  installedSkillsDir,
  parseFrontmatter,
} from "../capabilities/skill/discover.js";
export { collectStatus } from "../capabilities/sources/collectStatus.js";
export { sourcesModule } from "../capabilities/sources/index.js";
export { updateVerb } from "../capabilities/sources/update.verb.js";
export type { DetailLevel } from "../constants.js";
export {
  BIN_NAME,
  DETAIL_LEVELS,
  MCP_SERVER_NAME,
  RECOVERY_CLI_PREFIX,
  VERSION,
} from "../constants.js";
export {
  entityTotal,
  readPackIndex,
} from "../kernel/completion/entitySource.js";
export { default as distributionDefaults } from "../kernel/config/defaults.js";
export { evaluateProjectConfig } from "../kernel/config/evaluateProjectConfig.js";
export { installedDistribution } from "../kernel/distribution/registry.js";
export { asPragmaError } from "../kernel/error/fromTaskError.js";
export { PragmaError } from "../kernel/error/PragmaError.js";
export { MAX_LISTED_OPTIONS } from "../kernel/error/validOptions.js";
export {
  compilePack,
  compileStoryModule,
} from "../kernel/packs/compile.js";
export {
  DEFAULT_LIST_LIMIT,
  MAX_LIST_WINDOW,
} from "../kernel/packs/paging.js";
export type { LookupOutput } from "../kernel/packs/resolveEntity.js";
export {
  GLOB_EXPANSION_CAP,
  listEntityNames,
  resolveEntityIris,
} from "../kernel/packs/resolveEntity.js";
export { parsePackDefinition } from "../kernel/packs/schema.js";
export {
  nounsNamed,
  storyIssues,
} from "../kernel/packs/storyRules.js";
export type {
  NounLookups,
  PackCellLink,
  PackDefinition,
  PackEntity,
  PackExpandSelect,
  PackFilter,
  PackList,
  PackLookup,
  PackPage,
  PackRow,
} from "../kernel/packs/types.js";
export {
  distributionSource,
  isNestedExpand,
} from "../kernel/packs/types.js";
export { verbKey } from "../kernel/packs/uniqueness.js";
export type { MutationFlags } from "../kernel/project/cli/dispatch.js";
export {
  dispatch,
  dispatchPrepared,
  executeVerb,
  extractParams,
} from "../kernel/project/cli/dispatch.js";
export { mapExitCode } from "../kernel/project/cli/exitCodes.js";
export {
  nounVerbMap,
  resolveUnknownCommand,
} from "../kernel/project/cli/suggest.js";
export {
  buildInstructions,
  INSTRUCTIONS_MAX_CHARS,
} from "../kernel/project/mcp/instructions.js";
export {
  compactName,
  compactUri,
  DEFAULT_PREFIX_MAP,
} from "../kernel/render/index.js";
export { bootRuntime } from "../kernel/runtime/boot.js";
export { embeddedManifest } from "../kernel/runtime/graphpack/embedded.js";
export type { PackIndex } from "../kernel/runtime/graphpack/types.js";
export { SCHEMA_FILE } from "../kernel/runtime/graphpack/types.js";
export {
  activePackPath,
  packDir,
  readActivePack,
} from "../kernel/runtime/paths.js";
export { runStoreProbe } from "../kernel/runtime/probe.js";
export type { InspectResult } from "../kernel/runtime/readEntity.js";
export { ROSTER_THRESHOLD } from "../kernel/runtime/readEntity.js";
export { resolveSources } from "../kernel/runtime/resolveSources.js";
export type {
  GlobalFlags,
  PragmaRuntime,
  StoreSession,
} from "../kernel/runtime/types.js";
export { emitReference } from "../kernel/spec/emitReference.js";
export {
  emitSurface,
  emitVerb,
  kebabCase,
  toolName,
} from "../kernel/spec/emitSurface.js";
export type { Covenant } from "../kernel/spec/surfaceConformance.js";
export { assertConforms } from "../kernel/spec/surfaceConformance.js";
export type {
  CapabilityModule,
  McpListable,
  VerbSpec,
} from "../kernel/spec/types.js";
export { VOCABULARY } from "../kernel/vocabulary.js";
export {
  listVerbs,
  liveVerbs,
  lookupVerbs,
} from "./behavioral/liveReadSurface.js";
export { stableEvalCases } from "./eval/cases/stable.js";
export type {
  EvalCase,
  EvalEnv,
} from "./eval/harness.js";
export { runEvals } from "./eval/harness.js";
export type {
  FixtureGraph,
  FixtureGraphOptions,
} from "./helpers/fixtureGraph.js";
export { bootFixtureRuntime } from "./helpers/fixtureGraph.js";
export { buildFixtureRuntime } from "./helpers/packRuntime.js";
export {
  assertCliMcpParity,
  JSON_FLAGS,
  NO_MUTATION,
  noticeOf,
} from "./helpers/parity.js";
export {
  projectCli,
  TEST_FLAGS,
} from "./helpers/projectCli.js";
export { projectMcp } from "./helpers/projectMcp.js";
export { runCli } from "./helpers/runCli.js";
