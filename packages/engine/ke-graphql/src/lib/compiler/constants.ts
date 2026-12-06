// =============================================================================
// Compiler-only constants: the vocabulary IRIs and the artifact version used
// solely inside the seven-pass pipeline. The dependency-free vocabulary base
// shared across domains (namespace IRIs, rdf:type, rdfs:label, the XSD scalar
// table, reserved names, connection args) lives in the shared leaf — imported
// here to derive these compiler-internal IRIs without duplicating literals.
//
// Compiler queries use absolute IRIs so they work regardless of which prefixes
// the consumer registered on the store.
// =============================================================================

import { OWL, RDF, RDFS, XSD } from "../shared/index.js";

/** rdf:Property class IRI. */
export const RDF_PROPERTY = `${RDF}Property`;
/** rdf:first list predicate IRI. */
export const RDF_FIRST = `${RDF}first`;
/** rdf:rest list predicate IRI. */
export const RDF_REST = `${RDF}rest`;
/** rdf:nil list terminator IRI. */
export const RDF_NIL = `${RDF}nil`;

/** rdfs:subClassOf predicate IRI. */
export const RDFS_SUBCLASS_OF = `${RDFS}subClassOf`;
/** rdfs:domain predicate IRI. */
export const RDFS_DOMAIN = `${RDFS}domain`;
/** rdfs:range predicate IRI. */
export const RDFS_RANGE = `${RDFS}range`;
/** rdfs:Datatype class IRI. */
export const RDFS_DATATYPE = `${RDFS}Datatype`;

/** owl:Class class IRI. */
export const OWL_CLASS = `${OWL}Class`;
/** owl:ObjectProperty class IRI. */
export const OWL_OBJECT_PROPERTY = `${OWL}ObjectProperty`;
/** owl:DatatypeProperty class IRI. */
export const OWL_DATATYPE_PROPERTY = `${OWL}DatatypeProperty`;
/** owl:AnnotationProperty class IRI. */
export const OWL_ANNOTATION_PROPERTY = `${OWL}AnnotationProperty`;
/** owl:FunctionalProperty class IRI. */
export const OWL_FUNCTIONAL_PROPERTY = `${OWL}FunctionalProperty`;
/** owl:inverseOf predicate IRI. */
export const OWL_INVERSE_OF = `${OWL}inverseOf`;
/** owl:unionOf predicate IRI. */
export const OWL_UNION_OF = `${OWL}unionOf`;
/** owl:onDatatype predicate IRI (custom datatype restriction base). */
export const OWL_ON_DATATYPE = `${OWL}onDatatype`;
/** owl:withRestrictions predicate IRI (custom datatype facet list). */
export const OWL_WITH_RESTRICTIONS = `${OWL}withRestrictions`;

/** xsd:pattern facet IRI (custom datatype restrictions). */
export const XSD_PATTERN = `${XSD}pattern`;

/**
 * Extraction artifact format version. Bumped on any breaking change to the
 * serialized shape; deserialization rejects mismatched artifacts.
 *
 * 2 — `deferredSyntheticNamespaces`. A v1 artifact does not merely LACK the
 * field, which a default of `[]` would cover; it was produced by a Pass 1 that
 * had already folded a resolvable `graphql:prefix` into `namespaces`. Read
 * back today under `mode: "auto"`, it therefore projects the annotation-derived
 * prefix while a live compile of the same unchanged sources projects the
 * registered or synthetic one. Same source hash, two different schemas,
 * depending only on whether a cached artifact happened to be present — which
 * is the worst shape a cache bug takes.
 *
 * There is no migration that could recover the pre-overlay namespace map from
 * a v1 artifact: the fold is lossy, and what was folded is exactly what would
 * have to be recovered. So the version is bumped and old artifacts are
 * rejected with a regenerate instruction, which costs one recompile.
 *
 * 3 — `shaclConstraints` rows are read from the knowledge engine's shape
 * description and carry value constraints and presentation hints, and
 * `shapeGroups` is added. A v2 artifact's rows were read by the compiler's
 * own SHACL queries, which ignored severity, deactivation and implicit class
 * targets: the same sources would compile to a different schema.
 *
 * 4 — the extraction records the store's `validationMode` (under
 * `"enforce"` required fields are non-null and nothing is inferred from
 * data), `undeclaredSubclasses` and `definedInstances`, and a row marks a shape whose
 * sh:defaultValue or sh:values stands in for a missing value. A v3 artifact
 * has none of the three, and would promote fields a v4 one keeps nullable.
 */
export const ARTIFACT_VERSION = 4;

// ---------------------------------------------------------------------------
// Provenance — the seven-line contract block stamped onto the printed SDL:
// a banner line, then one `# key: value` line each for graphql-schema-spec,
// provider, mode, validated-store, revision, and prefixing.
//
// The values below are the DEFAULTS for the corresponding SchemaPluginOptions
// fields; compose reads `options.x ?? DEFAULT_X` so an unconfigured build still
// prints a complete, diffable header.
// ---------------------------------------------------------------------------

/**
 * The converged-base contract version this emitter targets.
 *
 * PLACEHOLDER — "1" is a literal until the spec document carries a real
 * version. It is emitted verbatim so that the day the spec is versioned, the
 * only change is this constant.
 */
export const GRAPHQL_SCHEMA_SPEC = "1";

/**
 * The SHACL version the shapes are read under: the knowledge engine's
 * default, the one a store that validates itself follows. Stamped into the
 * SDL header as `shacl-profile`.
 */
export const SHACL_PROFILE = "shacl-1.2";

/** Default projection mode (see SchemaPluginOptions.mode). */
export const DEFAULT_MODE = "annotated";

/** Default field-name prefixing policy (see SchemaPluginOptions.prefixing). */
export const DEFAULT_PREFIXING = "none";

/** Provider identity stamped in the header when the consumer names none. */
export const DEFAULT_PROVIDER = "unknown";

/** Source revision stamped in the header when the consumer names none. */
export const DEFAULT_REVISION = "0";
