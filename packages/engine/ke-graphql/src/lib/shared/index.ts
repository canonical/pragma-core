/**
 * The shared leaf domain: the dependency-free surface the other domains build
 * on — standard vocabulary IRIs, the XSD → GraphQL scalar table, the reserved
 * type names, the Relay connection and language arguments, the local-name helper, and
 * every IR/value/context type contract of the seven-pass pipeline. It imports
 * only `graphql`, `dataloader`, and `@canonical/ke` (types), never another
 * domain, so loaders, resolvers, and the TBox can depend on it without a cycle.
 *
 * @module shared
 */

export { default as compareCodePoints } from "./compareCodePoints.js";
export {
  COMMENT_LOCAL_NAMES,
  CONNECTION_ARGS,
  DCTERMS,
  DCTERMS_DESCRIPTION,
  DCTERMS_IS_PART_OF,
  DEFAULT_FACT_COUNT,
  DEFAULT_LANG,
  DEFINITION_LOCAL_NAMES,
  EMBEDDABLE_STRUCTURAL_FIELD_NAMES,
  GRAPHQL,
  GRAPHQL_TERMS,
  LABEL_LOCAL_NAMES,
  LANG_ARGS,
  LIST_ARGS,
  OWL,
  OWL_VERSION_INFO,
  RDF,
  RDF_TYPE,
  RDFS,
  RDFS_COMMENT,
  RDFS_LABEL,
  RESERVED_TYPE_NAMES,
  SH,
  SKOS,
  SKOS_BROADER,
  SKOS_DEFINITION,
  SKOS_PREF_LABEL,
  STANDARD_NAMESPACES,
  STRUCTURAL_FIELD_NAMES,
  STRUCTURAL_META,
  STRUCTURAL_URI,
  XSD,
  XSD_SCALARS,
} from "./constants.js";
export { default as getLocalName } from "./getLocalName.js";
export {
  type CustomDatatypes,
  default as isDatatypeWithin,
} from "./isDatatypeWithin.js";
export { default as resolveLang } from "./resolveLang.js";
export { default as resolveShapeSpec } from "./resolveShapeSpec.js";
export type * from "./types.js";
