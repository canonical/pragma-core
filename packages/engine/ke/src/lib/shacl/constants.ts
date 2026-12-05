/** The SHACL namespace. */
export const SH = "http://www.w3.org/ns/shacl#";

/** The RDF namespace. */
export const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";

/** The RDFS namespace. */
export const RDFS = "http://www.w3.org/2000/01/rdf-schema#";

/** The XSD namespace. */
export const XSD = "http://www.w3.org/2001/XMLSchema#";

/** The OWL namespace. */
export const OWL = "http://www.w3.org/2002/07/owl#";

export const RDF_TYPE = `${RDF}type`;
export const RDF_FIRST = `${RDF}first`;
export const RDF_REST = `${RDF}rest`;
export const RDF_NIL = `${RDF}nil`;
export const RDF_REIFIES = `${RDF}reifies`;
export const RDFS_CLASS = `${RDFS}Class`;
export const RDFS_LABEL = `${RDFS}label`;
export const RDFS_SUBCLASS_OF = `${RDFS}subClassOf`;
export const XSD_STRING = `${XSD}string`;
export const XSD_BOOLEAN = `${XSD}boolean`;
export const OWL_IMPORTS = `${OWL}imports`;
export const OWL_ONTOLOGY = `${OWL}Ontology`;
export const OWL_VERSION_IRI = `${OWL}versionIRI`;

/** The default severity of a shape or constraint. */
export const SH_VIOLATION = `${SH}Violation`;

/**
 * The severities SHACL 1.2 disallows by default when it decides
 * conformance: a result with one of them makes a node non-conforming.
 */
export const DEFAULT_DISALLOWED = [
  `${SH}Violation`,
  `${SH}Warning`,
  `${SH}Info`,
];

/**
 * Datatypes whose lexical space the store can check by casting. A literal of
 * one of these types is ill-typed when the cast of its lexical form fails.
 */
export const CASTABLE_DATATYPES = [
  "integer",
  "decimal",
  "float",
  "double",
  "boolean",
  "dateTime",
  "date",
  "time",
  "duration",
].map((name) => `${XSD}${name}`);

/**
 * Integer datatypes derived from `xsd:integer`, with their bounds. A literal
 * of one of them is ill-typed unless it casts to an integer in range.
 */
export const INTEGER_RANGES: Record<
  string,
  [bigint | undefined, bigint | undefined]
> = {
  [`${XSD}byte`]: [-128n, 127n],
  [`${XSD}short`]: [-32768n, 32767n],
  [`${XSD}int`]: [-2147483648n, 2147483647n],
  [`${XSD}long`]: [-9223372036854775808n, 9223372036854775807n],
  [`${XSD}unsignedByte`]: [0n, 255n],
  [`${XSD}unsignedShort`]: [0n, 65535n],
  [`${XSD}unsignedInt`]: [0n, 4294967295n],
  [`${XSD}unsignedLong`]: [0n, 18446744073709551615n],
  [`${XSD}positiveInteger`]: [1n, undefined],
  [`${XSD}nonNegativeInteger`]: [0n, undefined],
  [`${XSD}negativeInteger`]: [undefined, -1n],
  [`${XSD}nonPositiveInteger`]: [undefined, 0n],
};

/** Prefix of every variable the compiler generates, to keep them apart from query authors' names. */
export const VARIABLE_PREFIX = "ke_";

/**
 * The named graph a self-validating store writes its SHACL validation report
 * into. It is left out of the store's default graph: read it with
 * `GRAPH <urn:ke:validation> { … }`.
 */
export const VALIDATION_GRAPH = "urn:ke:validation";

/** The report node in the validation graph. */
export const VALIDATION_REPORT = `${VALIDATION_GRAPH}#report`;

/** The stem of a result's IRI in the validation graph; a digest of the result follows. */
export const VALIDATION_RESULT = `${VALIDATION_GRAPH}#result-`;

/** Links a result to its source shape's stable identity. */
export const VALIDATION_SHAPE = `${VALIDATION_GRAPH}#shape`;

/** Says why a run could not complete. */
export const VALIDATION_ERROR = `${VALIDATION_GRAPH}#error`;
