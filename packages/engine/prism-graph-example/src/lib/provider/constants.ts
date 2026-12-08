/**
 * Fixed strings for the example provider. Data, not logic — excluded from
 * coverage per the repo's constants-file convention.
 */

/** Namespace IRI of the transit ontology. */
export const METRO_NAMESPACE = "https://metro.example/onto#";

/** Prefix bound to {@link METRO_NAMESPACE}. */
export const METRO_PREFIX = "metro";

/** Namespace IRI of the geography ontology. */
export const GEO_NAMESPACE = "https://geo.example/onto#";

/** Prefix bound to {@link GEO_NAMESPACE}. */
export const GEO_PREFIX = "geo";

/** metro:platformCount, read by the field of the same name. */
export const PLATFORM_COUNT = `${METRO_NAMESPACE}platformCount`;

/** metro:servesLine, read by the field of the same name. */
export const SERVES_LINE = `${METRO_NAMESPACE}servesLine`;

/** metro:transferMinutes, read by the field of the same name. */
export const TRANSFER_MINUTES = `${METRO_NAMESPACE}transferMinutes`;

/** geo:location, read by the field of the same name. */
export const LOCATION = `${GEO_NAMESPACE}location`;

/** geo:latitude, read by the field of the same name. */
export const LATITUDE = `${GEO_NAMESPACE}latitude`;

/** geo:longitude, read by the field of the same name. */
export const LONGITUDE = `${GEO_NAMESPACE}longitude`;

/** geo:inZone, read by the field of the same name. */
export const IN_ZONE = `${GEO_NAMESPACE}inZone`;

/** metro:serviceStatus, read by the field of the same name. */
export const SERVICE_STATUS = `${METRO_NAMESPACE}serviceStatus`;

/** metro:timetable, read by the field of the same name. */
export const TIMETABLE = `${METRO_NAMESPACE}timetable`;

/** metro:network, read by the field of the same name. */
export const PART_OF_NETWORK = `${METRO_NAMESPACE}network`;

/** Namespace IRI of RDF Schema, which supplies this TBox's metaclass. */
export const RDFS_NAMESPACE = "http://www.w3.org/2000/01/rdf-schema#";

/** Prefix bound to {@link RDFS_NAMESPACE}. */
export const RDFS_PREFIX = "rdfs";

/**
 * The class every OntologyClass is an instance of. `EntityMeta.type` is
 * non-null and OntologyClass implements Node, so classes need a class of
 * their own — and `rdfs:Class` is an instance of itself, so the TBox is
 * reflexive at the top rather than arbitrarily terminated.
 */
export const META_CLASS_URI = `${RDFS_NAMESPACE}Class`;

/** The class the embeddable coordinate pair is an instance of. */
export const GEO_POINT_CLASS_URI = `${GEO_NAMESPACE}GeoPoint`;

/** rdfs:label: an entity's `labels`. */
export const RDFS_LABEL = `${RDFS_NAMESPACE}label`;

/** rdfs:comment: an entity's `comments`. */
export const RDFS_COMMENT = `${RDFS_NAMESPACE}comment`;

/** skos:definition: an entity's `definitions`. */
export const SKOS_DEFINITION = "http://www.w3.org/2004/02/skos/core#definition";

/** skos:prefLabel: the label after rdfs:label. */
export const SKOS_PREF_LABEL = "http://www.w3.org/2004/02/skos/core#prefLabel";

/** skos:broader: the first default of the `parent` slot. */
export const SKOS_BROADER = "http://www.w3.org/2004/02/skos/core#broader";

/** dcterms:isPartOf: the second default of the `parent` slot. */
export const DCTERMS_IS_PART_OF = "http://purl.org/dc/terms/isPartOf";

/** dcterms:description: the last default of the `description` slot. */
export const DCTERMS_DESCRIPTION = "http://purl.org/dc/terms/description";

/** owl:versionInfo: the default of the `version` slot. */
export const OWL_VERSION_INFO = "http://www.w3.org/2002/07/owl#versionInfo";

/** How many facts `EntitySlots.facts` answers when the caller does not say. */
export const DEFAULT_FACT_COUNT = 3;

/** Language `EntityMeta`'s arguments default to, per the contract SDL. */
export const DEFAULT_LANG = "en";

/** Page size used when a connection query supplies neither `first` nor `last`. */
export const DEFAULT_PAGE_SIZE = 20;

/** Page size of a TBox list or a search when `first` is omitted, per the contract. */
export const LIST_PAGE_SIZE = 50;

/** The largest page of a TBox list or a search, per the contract. */
export const MAX_LIST_PAGE_SIZE = 100;

/** How many links of a text are read for its mentions, per the contract. */
export const MAX_MENTION_LINKS = 100;

/** The single path the demo server answers on. */
export const GRAPHQL_PATH = "/graphql";
