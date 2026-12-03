export { default as createNamespace } from "./createNamespace.js";
export { default as createStore } from "./createStore.js";
export { default as definePlugin } from "./definePlugin.js";
export {
  escapeSparqlURI,
  escapeSparqlValue,
  markAsURI,
  sparql,
} from "./sparql.js";
export type {
  AskResult,
  Binding,
  ConstructResult,
  GraphName,
  InferQueryResult,
  InlineSource,
  Plugin,
  PluginContext,
  PrefixMap,
  Quad,
  QueryResult,
  ReloadOptions,
  ResolvedSource,
  SelectResult,
  ShaclPath,
  ShaclProfileName,
  SourceConfig,
  SourceSpec,
  SPARQL,
  Store,
  StoreConfig,
  Term,
  TermBinding,
  Triple,
  URI,
  ValidateOptions,
  ValidationReport,
  ValidationResult,
} from "./types.js";
export { default as validateIri } from "./validateIri.js";
