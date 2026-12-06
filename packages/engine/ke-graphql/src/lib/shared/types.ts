// =============================================================================
// @canonical/ke-graphql — Shared type contracts
//
// The intermediate representations of the seven-pass pipeline (extract →
// build → validate → map → emit → wire-relay → compose), plus the resolver
// runtime values and the per-request context. Everything before the IR is
// extraction; everything after it is emission. These types are a public
// contract (Prisma-DMMF style): consumers can inspect RawExtraction,
// OntologyIR, and MappedIR.
//
// They live in the shared leaf (not the compiler) so the loader, resolver, and
// TBox domains can depend on them without importing back from their
// orchestrator.
// =============================================================================

import type { Store, ValidationMode, ValidationReport } from "@canonical/ke";
import type DataLoader from "dataloader";

// ---------------------------------------------------------------------------
// Diagnostics
//
// The compiler never aborts on the first error: every pass runs to completion
// and returns its output plus diagnostics. At the end of the pipeline, any
// error-severity diagnostic refuses the compile (CompilationError carrying
// the full list); warnings and infos never do. Codes are stable and
// append-only (X001 is retired and never reused).
// ---------------------------------------------------------------------------

/** Severity of a compiler diagnostic; any error refuses the compile at the end of the pipeline. */
export type DiagnosticSeverity = "error" | "warning" | "info";

/** Stable, append-only diagnostic codes emitted by the compiler passes. */
export type DiagnosticCode =
  // Extraction
  | "E001" // SPARQL query failed
  // Annotation resolution (head of the build pass) + projection modes
  | "A001" // conflicting graphql: annotation values — never tiebroken
  | "A002" // graphql: annotation targets a foreign or unknown IRI
  | "A003" // malformed graphql: annotation value
  | "A004" // unrecognized graphql: term or inapplicable target kind — ignored
  | "A005" // consumer config shadows a graphql: annotation — config wins
  | "A006" // mode "auto": annotations present but the overlay is not consulted
  | "A007" // mode "explicit": classes outside the expose allowlist not projected
  | "A008" // mode "explicit": field omitted — its range class is not exposed
  | "A009" // graphql:nonNull or nonNullOverrides: removed — a requirement is a shape
  // Build
  | "B001" // class cycle in subClassOf chain
  | "B002" // property references unknown class in domain
  | "B003" // property references unknown class/datatype in range
  | "B004" // inverse property references unknown property
  | "B005" // two namespaces claim one prefix with no declaration in play
  // Validation
  | "V001" // blank-node-only class (embeddable)
  | "V002" // property has no rdfs:domain (domainless)
  | "V003" // asymmetric owl:inverseOf
  | "V004" // self-referential relationship in ABox
  | "V005" // functional property with multiple values in ABox
  | "V006" // boolean-as-string mismatch
  | "V007" // annotation property filtered from ABox schema
  | "V008" // custom datatype mapped to base XSD type
  | "V009" // cross-vocabulary subClassOf
  | "V010" // SHACL sh:maxCount 0 — field omitted for a class
  | "V011" // SHACL sh:or — most permissive interpretation applied
  | "V012" // SHACL sh:in enum constraint — mapped to String
  | "V013" // property declares multiple rdfs:domain classes
  | "V014" // ABox predicate not declared in any loaded TBox
  | "V015" // class forced abstract by mapping but has direct instances
  | "V016" // concrete class with subclasses — polymorphic returns flattened
  | "V017" // SHACL sh:minCount above sh:maxCount — no instance can conform
  | "V018" // SHACL sh:datatype contradicts the property's range
  | "V019" // SHACL sh:class names a class outside the property's range
  | "V020" // SHACL sh:class narrows a range the field's type cannot narrow
  | "V021" // a definition outside the definitions graph — ignored by the schema
  // Mapping
  | "M001" // name collision after GraphQL name mapping
  | "M002" // class local name is not a legal GraphQL name — sanitized
  | "M003" // custom mapping references unknown property/class
  | "M004" // type name collision auto-resolved by namespace prefixing
  | "M005" // property claims a structural field name (uri/_meta)
  | "M006" // one union name minted with two different member sets
  | "M007" // required field kept nullable on a store that enforces its shapes
  // Emission
  | "X002" // union type created for polymorphic range
  | "X003" // union type synthesized from anonymous range
  // Relay wiring
  | "W001" // two root query fields claim one name — the later is dropped
  // Composition
  | "C001" // extension references unknown type
  | "C002" // extension field conflicts with generated field
  | "C003"; // schema validation failed

/** One problem (or notice) reported by a compiler pass. */
export interface Diagnostic {
  severity: DiagnosticSeverity;
  code: DiagnosticCode;
  message: string;
  /** OWL URI that caused the diagnostic, when attributable. */
  source?: string;
  /** Compiler pass that emitted it. */
  phase: string;
}

/** The uniform pass envelope: an output plus the diagnostics it produced. */
export interface PassResult<T> {
  output: T;
  diagnostics: Diagnostic[];
}

// ---------------------------------------------------------------------------
// Pass 1 output — RawExtraction
//
// Direct output of the extraction queries. Includes the ABox probes
// (instance stats, self-references, functional violations, undeclared
// predicates, annotations, blank-node depth) so that Passes 2–7 never touch
// the store.
// ---------------------------------------------------------------------------

/** A class row as extracted from the store (Pass 1, pre-IR). */
export interface RawClass {
  uri: string;
  label?: string;
  definition?: string;
  /** Direct rdfs:subClassOf URIs (blank-node superclasses are filtered). */
  superclasses: string[];
}

/** OWL property flavor: object, datatype, or annotation property. */
export type RawPropertyKind = "object" | "datatype" | "annotation";

/** A property row as extracted from the store (Pass 1, pre-IR). */
export interface RawProperty {
  uri: string;
  label?: string;
  definition?: string;
  kind: RawPropertyKind;
  /** rdfs:domain URIs (0 or more). */
  domains: string[];
  /** rdfs:range URIs (0 or more, usually 1). */
  ranges: string[];
}

/** One owl:inverseOf declaration (property → its declared inverse). */
export interface RawInverse {
  property: string;
  inverse: string;
}

/** A custom datatype declaration (owl:onDatatype restriction). */
export interface RawDatatype {
  uri: string;
  /** The xsd: type it restricts (owl:onDatatype). */
  baseType?: string;
  /** xsd:pattern restriction value, when present. */
  pattern?: string;
  /** The members of a union datatype (owl:unionOf), when it is one. */
  members?: string[];
}

/** A literal as a [lexical form, language tag] pair; the tag is "" when absent. */
export type RawText = readonly [value: string, language: string];

/**
 * What one property shape says about one property on one class, read from
 * the knowledge engine's shape description. A row exists for each property
 * shape with a single-predicate path that an active, unconditional node
 * shape attaches to a class it targets — directly, or inside an `sh:or`
 * branch. Constraint facts come only from active constraints at
 * `sh:Violation` severity, because only those are what validation enforces;
 * the presentation hints come from the shape whatever its severity.
 */
export interface RawShaclConstraint {
  targetClass: string;
  property: string;
  /** The property shape's stable identity (the engine's shape id). */
  shape: string;
  /** The property shape's own sh:severity: it decides whose hints win. */
  severity: string;
  /** True when the property shape sits in an sh:or branch (V011). */
  fromOr?: boolean;
  minCount?: number;
  maxCount?: number;
  /** sh:datatype IRI. */
  datatype?: string;
  /** sh:class IRIs: every value must be an instance of each. */
  classes?: string[];
  /** sh:nodeKind IRI. */
  nodeKind?: string;
  /** sh:in values, as lexical forms or IRIs (V012). */
  inValues?: string[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  /** sh:uniqueLang true. */
  uniqueLang?: boolean;
  /** sh:name values. */
  names?: RawText[];
  /** sh:description values. */
  descriptions?: RawText[];
  /** sh:order. */
  order?: number;
  /** sh:group IRI. */
  group?: string;
  /** sh:defaultValue, as its lexical form or IRI. */
  defaultValue?: string;
  /**
   * The shape states sh:defaultValue or sh:values: under SHACL 1.2 those
   * values count towards its sh:minCount when the data has none.
   */
  defaulted?: true;
}

/** A sh:PropertyGroup that a property shape names. */
export interface RawShapeGroup {
  uri: string;
  /** rdfs:label values. */
  labels: RawText[];
  /** sh:order. */
  order?: number;
}

/** An owl:unionOf declaration — named union class or anonymous range union. */
export interface RawUnion {
  /** URI if named union class; undefined if anonymous range. */
  uri?: string;
  /** Property URI if anonymous range; undefined if named class. */
  property?: string;
  members: string[];
}

/** Instance counts for one class: total assertions and named (non-blank). */
export interface InstanceStats {
  total: number;
  named: number;
}

/**
 * The RDF value kind of a `graphql:` vocabulary assertion's object: a
 * NamedNode ("iri") or a Literal ("literal"). Captured with the value so
 * Pass 2 can validate each term's expected kind (A003) without re-querying
 * the store; blank-node objects are not capturable (no stable identity to
 * serialize) and are dropped at extraction.
 */
export type GraphqlAnnotationValueKind = "iri" | "literal";

/**
 * One `graphql:` vocabulary assertion as extracted from the store:
 * [target IRI, term IRI, object value, object kind]. Rows are plain tuples
 * so the extraction artifact serializes them verbatim.
 */
export type GraphqlAnnotationRow = readonly [
  target: string,
  term: string,
  value: string,
  kind: GraphqlAnnotationValueKind,
];

/**
 * Pass 1 output: the complete, serializable result of the extraction queries
 * — the TBox structure plus the ABox probes that keep Passes 2–7 pure.
 */
export interface RawExtraction {
  classes: RawClass[];
  properties: RawProperty[];
  inverses: RawInverse[];
  functionals: Set<string>;
  datatypes: RawDatatype[];
  /** namespace URI → prefix. */
  namespaces: Map<string, string>;
  /**
   * Namespaces that got a serial synthetic prefix (nothing registered) AND
   * carry a resolvable `graphql:prefix` declaration — the one case where the
   * synthetic-prefix warning (E001) cannot be decided during extraction.
   * Whether the declaration replaces the synthetic is a MODE question, and
   * extraction is mode-independent by construction (one artifact serves every
   * projection mode). Pass 2 knows the mode: it raises the deferred warning
   * for every namespace its bound overlay leaves on the synthetic — under
   * mode "auto" that is all of them — and stays silent for the rest.
   */
  deferredSyntheticNamespaces?: readonly string[];
  shaclConstraints: RawShaclConstraint[];
  /** The property groups the rows of `shaclConstraints` name, ordered by IRI. */
  shapeGroups: RawShapeGroup[];
  unions: RawUnion[];

  // ── ABox probes (keep later passes pure) ──
  /** Per class URI: instance counts (total, named i.e. non-blank). */
  instanceStats: Map<string, InstanceStats>;
  /** Properties with at least one self-referential assertion (V004). */
  selfReferential: Set<string>;
  /** Functional properties with >1 value on some instance (V005). */
  functionalViolations: Set<string>;
  /** ABox predicates not declared in any loaded TBox (V014). */
  undeclaredPredicates: Set<string>;
  /**
   * Annotation-property assertions: target URI -> (annotation property URI
   * -> value). Extracted here so the TBox schema never touches the store
   * (acceptanceCriteria/completionGuidance live on PropertyNode).
   */
  annotations: Map<string, Map<string, string>>;
  /** True when some blank node's object is itself a blank node. The entity
   * loader fetches only a single-hop blank-node closure, so deeper nesting
   * would be truncated. */
  deepBlankNesting: boolean;
  /**
   * Every `graphql:` vocabulary assertion in the store, captured verbatim:
   * deduplicated (RDF set semantics — the same assertion loaded twice is one
   * fact, not a conflict) and sorted by (target, term, kind, value) so
   * artifacts and diagnostic messages are deterministic. Capture is
   * mode-independent — the artifact must serve any projection mode at
   * rebuild time; resolution and validation happen in Pass 2.
   */
  graphqlAnnotations: readonly GraphqlAnnotationRow[];
  /**
   * How the store the extraction was read from validates itself. Under
   * `"enforce"` the schema promises required fields non-null, and so reads
   * nothing from the data: abstract and embeddable come from declarations.
   */
  validationMode: ValidationMode;
  /**
   * Subjects of `rdfs:subClassOf` that are not declared `owl:Class` (an IRI,
   * or `_:` and a label for a blank node), with their superclasses. SHACL
   * `sh:class` counts their instances, the schema has no type for them.
   */
  undeclaredSubclasses: readonly RawClassAxiom[];
  /**
   * Per declared class, the direct instances the definitions themselves
   * state, by class; empty unless the store loaded its definitions into
   * DEFINITIONS_GRAPH. With a definitions graph the abstract and embeddable
   * heuristics count these, never the data's, so the schema stays a
   * function of the definitions; a class declared abstract that has one is
   * a compile error on a store that enforces its shapes.
   */
  definedInstances: ReadonlyArray<readonly [string, InstanceStats]>;
  /**
   * The store loaded its definitions into DEFINITIONS_GRAPH: every
   * definition (classes, properties, datatypes, annotations, shapes) was
   * read from that graph alone, and the schema reads nothing from the data.
   */
  definitionsGraph: boolean;
  /**
   * The digest of the shapes read from DEFINITIONS_GRAPH (see ke's
   * `ShapesDescription.digest`); undefined without a definitions graph. A
   * schema that promises from them serves only a run that enforced the same.
   */
  shapesDigest?: string;
}

/** A subclass axiom whose subject the schema does not project. */
export interface RawClassAxiom {
  subject: string;
  superclasses: readonly string[];
}

// ---------------------------------------------------------------------------
// Pass 2 output — OntologyIR
// ---------------------------------------------------------------------------

/** A discovered namespace: prefix, URI, and its class/property counts. */
export interface NamespaceInfo {
  prefix: string;
  uri: string;
  classCount: number;
  propertyCount: number;
}

/** A class in the typed ontology IR (Pass 2 output). */
export interface ClassNode {
  uri: string;
  /** Display label, TOTAL: the asserted rdfs:label, else the IRI local name. */
  label: string;
  /**
   * The ASSERTED rdfs:label alone — absent when the ontology asserts none, so
   * `label`'s local-name fallback stays recoverable. R-6 scopes `_meta.label`
   * to what a curator wrote; `_meta.title` is the total alternative, which is
   * why one is nullable and the other is not.
   */
  assertedLabel?: string;
  definition?: string;
  /** Namespace prefix ('ds', 'cs', 'anatomy', …). */
  namespace: string;
  /** Direct parent classes (rdfs:subClassOf). */
  superclasses: readonly string[];
  /** Transitive superclass closure, most specific first. */
  ancestors: readonly string[];
  /** Direct subclasses. */
  subclasses: readonly string[];
  /** No direct instances + has subclasses (or custom override). */
  isAbstract: boolean;
  /**
   * Instances are exclusively blank nodes (from Pass 1 instanceStats) or
   * forced via custom mapping. Embeddable types implement no Node interface
   * and have no `uri` or root queries — but they DO carry `_meta`, because
   * self-description is a fact about the class, not about identity.
   */
  embeddable: boolean;
  /** Properties whose rdfs:domain is this class. */
  ownProperties: readonly string[];
  /** Own + inherited properties, own first. */
  allProperties: readonly string[];
}

/**
 * What the shapes say about a (class, property) pair: cardinality, value
 * constraints and presentation hints, merged over the shapes on that one
 * class. Every shape on a class and its ancestors applies together; see
 * `resolveShapeSpec` for the conjunction a field reads.
 */
export interface ShapeSpec {
  singular: boolean;
  /** sh:minCount >= 1 at sh:Violation severity. */
  required: boolean;
  /**
   * How a value is required, when it is: `"plain"` when a property shape
   * attached directly to the class requires it and states no sh:defaultValue
   * or sh:values; `"defaulted"` when every such shape states one, so a store
   * with no value conforms; `"branch"` when only sh:or branches require it.
   */
  requirement?: "plain" | "defaulted" | "branch";
  omit: boolean;
  minCount?: number;
  maxCount?: number;
  datatype?: string;
  classes?: readonly string[];
  nodeKind?: string;
  oneOf?: readonly string[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  uniqueLang?: boolean;
  names?: readonly RawText[];
  descriptions?: readonly RawText[];
  order?: number;
  group?: string;
  defaultValue?: string;
}

/** Property flavor carried through from extraction into the IR. */
export type PropertyKind = RawPropertyKind;

/** A property range resolved to a GraphQL scalar. */
export interface ScalarRange {
  kind: "scalar";
  xsd: string;
  graphqlScalar: "String" | "Boolean" | "Int" | "Float";
  customDatatype?: string;
  /** True when the ontology declares no range and String is assumed. */
  assumed?: boolean;
}

/** A property range resolved to a known class. */
export interface ClassRange {
  kind: "class";
  uri: string;
}

/** A property range resolved to a union of classes. */
export interface UnionRange {
  kind: "union";
  name?: string;
  members: readonly string[];
}

/** A property range that resolved to nothing known (B003 → String). */
export interface UnknownRange {
  kind: "unknown";
  raw: string;
}

/** The resolved range of a property: scalar, class, union, or unknown. */
export type RangeSpec = ScalarRange | ClassRange | UnionRange | UnknownRange;

/** A property in the typed ontology IR (Pass 2 output). */
export interface PropertyNode {
  uri: string;
  label: string;
  definition?: string;
  namespace: string;
  kind: PropertyKind;
  domains: readonly string[];
  range: RangeSpec;
  /**
   * Default cardinality. True = singular. Resolved by precedence:
   * custom mapping > graphql:singular > owl:FunctionalProperty >
   * owl:cardinality > SHACL maxCount 1 > kind default (datatype → singular,
   * object → list).
   */
  functional: boolean;
  /**
   * `functional` restated ONLY when an explicit tier decided it — a custom
   * mapping or `graphql:singular`. Absent means the heuristics did (owl,
   * SHACL, kind), which is what per-class SHACL is allowed to override.
   * Consumers resolving a property's cardinality ON A CLASS consult this
   * before the per-class SHACL spec's `singular`, so the two top tiers of
   * the documented precedence are not silently outranked by a shape. It
   * governs the SINGULAR axis alone: `required` and `omit` have no explicit
   * tier and stay per-class SHACL's to decide.
   */
  explicitSingular?: boolean;
  /** What the shapes say per class (SHACL). Key: class URI. */
  classShapes: ReadonlyMap<string, ShapeSpec>;
  /** Inverse property URI when declared via owl:inverseOf. */
  inverse?: string;
  isAnnotation: boolean;
  /** Annotation values targeting THIS property (annotation prop URI -> value). */
  annotations: ReadonlyMap<string, string>;
}

/**
 * Class-targeted `graphql:` overrides, resolved and validated. Absent fields
 * mean "unannotated — the heuristic decides"; `abstract`/`embeddable` are
 * tri-state exactly like the config knobs (an explicit `false` forces the
 * heuristic off).
 */
export interface GraphqlClassOverlay {
  /** graphql:name — verbatim GraphQL type name (never pluralized/prefixed). */
  name?: string;
  /** graphql:abstract — interface vs concrete type, overriding detection. */
  abstract?: boolean;
  /** graphql:embeddable — embedded (no uri/roots), overriding detection. */
  embeddable?: boolean;
  /** graphql:expose — allowlist membership under `mode: "explicit"`. */
  expose?: boolean;
  /** graphql:titleFrom — predicate heading the `_meta.title` chain. */
  titleFrom?: string;
  /** graphql:labelFrom — predicate heading the `_meta.label` chain. */
  labelFrom?: string;
  /** graphql:commentFrom — predicate heading the `_meta.comment` chain. */
  commentFrom?: string;
  /** graphql:definitionFrom — predicate heading the `_meta.definition` chain. */
  definitionFrom?: string;
}

/** Property-targeted `graphql:` overrides, resolved and validated. */
export interface GraphqlPropertyOverlay {
  /** graphql:name — verbatim GraphQL field name (never pluralized/prefixed). */
  name?: string;
  /** graphql:singular — cardinality: config > annotation > functional > SHACL > kind. */
  singular?: boolean;
  /** graphql:inverse — declared-pair inverse (same semantics as owl:inverseOf). */
  inverse?: string;
  /**
   * graphql:searchable — IR capture ONLY in this release: no schema surface
   * reads it (no search root field, no connection, no OntologyProperty
   * field), so the emitted SDL is byte-identical with or without the term.
   * Captured for a future search index; no schema surface reads it yet.
   * Its recorded default, decided here so the boundary is explicit: an
   * ontology with ZERO graphql:searchable annotations indexes the
   * descriptive-chain sources (title/label/definition) — a silently empty
   * index is rejected, and no server-side predicate/class config block
   * replaces this term.
   */
  searchable?: boolean;
}

/**
 * The resolved `graphql:` annotation overlay: one validated source of truth
 * for every consumption site (`config ?? overlay ?? heuristic`). Produced at
 * the head of Pass 2 from RawExtraction.graphqlAnnotations and carried on
 * the IR so Passes 3–7 and the TBox never re-derive it.
 */
export interface GraphqlOverlay {
  classes: ReadonlyMap<string, GraphqlClassOverlay>;
  properties: ReadonlyMap<string, GraphqlPropertyOverlay>;
  /** graphql:prefix — namespace IRI → declared prefix (validated, injective). */
  prefixes: ReadonlyMap<string, string>;
}

/** Pass 2 output: the typed class/property graph plus namespace inventory. */
export interface OntologyIR {
  classes: ReadonlyMap<string, ClassNode>;
  properties: ReadonlyMap<string, PropertyNode>;
  namespaces: ReadonlyMap<string, NamespaceInfo>;
  /** The resolved `graphql:` annotation overlay (empty when unannotated). */
  graphql: GraphqlOverlay;
  /** Carried through from Pass 1 for the validate/map passes. */
  extraction: RawExtraction;
}

// ---------------------------------------------------------------------------
// Pass 4 output — MappedIR
// ---------------------------------------------------------------------------

/** Which of the eight resolver templates a mapped field instantiates. */
export type ResolverTemplate =
  | "datatype"
  | "datatype-list"
  | "object-singular"
  | "object-list"
  | "embedded-singular"
  | "embedded-list"
  | "inverse"
  | "meta";

/** The GraphQL type a mapped field resolves to: scalar, named type, or union. */
export type FieldTypeSpec =
  | { kind: "scalar"; name: string }
  | { kind: "type"; name: string }
  | { kind: "union"; name: string; members: readonly string[] };

/** A GraphQL field mapped from an OWL property (Pass 4 output). */
export interface MappedField {
  owlUri: string;
  graphqlName: string;
  type: FieldTypeSpec;
  nullable: boolean;
  list: boolean;
  resolverTemplate: ResolverTemplate;
  propertyUri: string;
  /** For inverse fields: the forward property whose assertions are reversed. */
  inverseOf?: string;
  /**
   * The field's description in the SDL: the shape's sh:description, else the
   * property's definition, then one line of the shape's limits.
   */
  description?: string;
  /**
   * True when the field takes a `lang` argument and answers the value in that
   * language: a property shaped `rdf:langString` with `sh:uniqueLang true`.
   */
  lang?: boolean;
}

/** A GraphQL object type mapped from a concrete OWL class (Pass 4 output). */
export interface MappedType {
  owlUri: string;
  graphqlName: string;
  /** GraphQL interface names this type implements (ancestors). */
  interfaces: readonly string[];
  fields: ReadonlyMap<string, MappedField>;
  embeddable: boolean;
  namespace: string;
  /** Pluralized root listing field name (e.g. "categories"). */
  pluralName: string;
  /** Singular root lookup field name (e.g. "category"). */
  singularName: string;
}

/** A GraphQL interface mapped from an abstract OWL class (Pass 4 output). */
export interface MappedInterface {
  owlUri: string;
  graphqlName: string;
  parentInterfaces: readonly string[];
  fields: ReadonlyMap<string, MappedField>;
}

/**
 * Bidirectional OWL URI ↔ GraphQL name lookup. Type names map globally;
 * field names are scoped per type ("Type.field").
 */
export interface NameMap {
  /** OWL URI → GraphQL name. */
  toGraphQL(uri: string): string | undefined;
  /** GraphQL name → OWL URI. Field names are scoped per type: "Type.field". */
  toOWL(name: string): string | undefined;
  entries(): Iterable<[string, string]>;
}

/** A GraphQL union produced from an owl:unionOf range (Pass 4 output). */
export interface MappedUnion {
  name: string;
  /** Concrete member type names (abstract members already expanded). */
  members: readonly string[];
}

/** Pass 4 output: the complete GraphQL-shaped view of the ontology. */
export interface MappedIR {
  types: ReadonlyMap<string, MappedType>;
  interfaces: ReadonlyMap<string, MappedInterface>;
  unions: ReadonlyMap<string, MappedUnion>;
  nameMap: NameMap;
  namespaces: ReadonlyMap<string, NamespaceInfo>;
  /** The OntologyIR, carried for resolver closures (meta fields, tbox). */
  ir: OntologyIR;
}

// ---------------------------------------------------------------------------
// Resolver runtime values
// ---------------------------------------------------------------------------

/** A predicate URI → object values map for one entity. */
export type TripleSet = Map<string, TripleValue[]>;

/** One RDF object value: a URI reference, a literal, or a blank node. */
export type TripleValue =
  | { kind: "uri"; value: string }
  | { kind: "literal"; value: string; datatype?: string; language?: string }
  | { kind: "blank"; id: string; triples: TripleSet };

/**
 * The uniform parent value flowing through every resolver. Named entities
 * carry their ABSOLUTE IRI — the same string SPARQL, the loaders, `Node.uri`,
 * `node(id:)`, and the connection cursors all key on. Embedded blank-node
 * values carry uri: null (a blank node has no stable identity to expose).
 */
export interface EntityValue {
  uri: string | null;
  typename: string;
  triples: TripleSet;
}

/** The decoded form of an inverse-loader cache key. */
export interface InverseKey {
  /** The forward OWL property URI whose assertions are reversed. */
  property: string;
  /** The entity (full IRI) being pointed at. */
  object: string;
}

/**
 * The per-request GraphQL context: the three DataLoaders, the name map, the
 * store escape hatch, and the runtime warning channel. Extensions may stash
 * their own state on it.
 */
export interface CompilerContext {
  entityLoader: DataLoader<string, EntityValue | null>;
  listLoader: DataLoader<string, string[]>;
  inverseLoader: DataLoader<string, string[]>;
  nameMap: NameMap;
  /**
   * The compiled namespace inventory. The pagination path performs NO
   * full ↔ prefixed conversion — windows, cursors, and loader keys are the
   * absolute IRI end to end. The inventory serves exactly two edges: the
   * singular `<type>(uri:)` lookup's input expansion (toFull) and display
   * (toPrefixed, for consumers rendering a short form).
   */
  namespaces: ReadonlyMap<string, NamespaceInfo>;
  /**
   * The ke store (escape hatch for extensions). May be a Promise for
   * lazy-store boots: ABox loaders await it; TBox resolvers never touch it.
   */
  store: Store | Promise<Store>;
  /** Resolver-time warning channel (e.g. literal coercion failures). */
  warn: RuntimeWarningHandler;
  /**
   * The validation run the context was made under: recorded when it is made
   * over a resolved store, else at its first use. A schema that promises
   * required fields refuses the context once its store has a newer run,
   * since its loaders hold the older graph.
   */
  servedRun?: { readonly run: ValidationReport | undefined };
  /** Extension state (search index, back-link index, …) — consumer-owned. */
  [key: string]: unknown;
}

/** Receives resolver-time warnings (e.g. literal coercion failures). */
export type RuntimeWarningHandler = (warning: {
  property: string;
  value: string;
  reason: string;
}) => void;

// ---------------------------------------------------------------------------
// Query surface
// ---------------------------------------------------------------------------

/**
 * The query surface the compiler needs. Satisfied by both ke's
 * PluginContext.query (compile time) and Store.query (request time).
 */
export type QueryFn = (
  query: string,
) => Promise<import("@canonical/ke").QueryResult>;
