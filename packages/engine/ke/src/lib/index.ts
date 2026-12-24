export { DEFINITIONS_GRAPH } from "./constants.js";
export { default as createNamespace } from "./createNamespace.js";
export { default as createStore } from "./createStore.js";
export { describeValidationResult, VALIDATION_GRAPH } from "./shacl/index.js";
export {
  escapeSparqlURI,
  escapeSparqlValue,
  markAsURI,
  sparql,
} from "./sparql.js";
export type {
  AskResult,
  Binding,
  ConstraintDescription,
  ConstructResult,
  DescribeShapesOptions,
  Engine,
  GraphName,
  InferQueryResult,
  InlineSource,
  PrefixMap,
  PropertyGroupDescription,
  Quad,
  QueryResult,
  RdfFormat,
  ResultDescription,
  SelectResult,
  ShaclPath,
  ShaclProfileName,
  ShapeDescription,
  ShapesDescription,
  ShapeTarget,
  SourceConfig,
  SourceSpec,
  SPARQL,
  Store,
  StoreConfig,
  StoreMembers,
  StoreValidation,
  Term,
  TermBinding,
  Triple,
  URI,
  ValidateOptions,
  ValidationMode,
  ValidationReport,
  ValidationResult,
} from "./types.js";
export { default as validateIri } from "./validateIri.js";
