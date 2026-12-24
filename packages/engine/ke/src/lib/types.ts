// =============================================================================
// @canonical/ke — Core type definitions
//
// This file defines the public API surface of the ke triple store runtime.
// Every type here is part of the package contract. Changes require semver
// consideration.
// =============================================================================

// ---------------------------------------------------------------------------
// Branded types
//
// Branded types add compile-time safety to string values that have semantic
// meaning. A URI is a string at runtime, but TypeScript won't let you pass
// a plain string where a URI is expected. This catches bugs like passing a
// component name where a URI is needed.
//
// The brands exist only in the type system — they have zero runtime cost.
// To create a branded value, use the helpers: `createNamespace()` for URIs,
// `sparql` tagged template for SPARQL strings.
// ---------------------------------------------------------------------------

/** A string that represents an RDF URI (IRI). Created via `createNamespace()` or `markAsURI()`. */
declare const URIBrand: unique symbol;
export type URI = string & { [URIBrand]: true };

/**
 * A string that represents a SPARQL query. Created via the `sparql` tagged template.
 *
 * The type parameter `Q` captures the literal string type of the query,
 * enabling `InferQueryResult<Q>` to narrow the return type at compile time.
 * For example, `sparql\`SELECT ...\`` produces `SPARQL<"SELECT ...">`, which
 * makes `store.query()` return `SelectResult` instead of the full union.
 */
declare const SPARQLBrand: unique symbol;
export type SPARQL<Q extends string = string> = Q & { [SPARQLBrand]: true };

/** A string that represents an RDF named graph identifier. */
declare const GraphNameBrand: unique symbol;
export type GraphName = string & { [GraphNameBrand]: true };

declare const EngineBrand: unique symbol;

/**
 * The RDF engine a store runs on, ready to use. It is opaque: hand it to
 * `createStore()` as it is. `loadEngine()` of `@canonical/ke/node` gives it
 * on Node, `startEngine()` of `@canonical/ke/web` in a browser or a worker.
 */
export interface Engine {
  readonly [EngineBrand]: true;
}

// ---------------------------------------------------------------------------
// Prefix map
//
// A PrefixMap maps short prefix names to full namespace IRIs. When registered
// at store creation, these prefixes are automatically prepended as PREFIX
// declarations to every SPARQL query the store executes.
//
// This means you can write:
//   store.query(sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`)
//
// Instead of:
//   store.query(sparql`SELECT ?name WHERE { ?c a <https://ds.canonical.com/UIBlock> ; <https://ds.canonical.com/name> ?name }`)
//
// How it works internally:
// 1. Consumer passes `prefixes: { ds: "https://ds.canonical.com/" }` to `createStore()`
// 2. The store keeps a frozen copy of this map
// 3. On every `store.query()` call, `expandPrefixes()` prepends
//    `PREFIX ds: <https://ds.canonical.com/>` before the query string
// 4. Oxigraph's SPARQL parser resolves `ds:UIBlock` → `<https://ds.canonical.com/UIBlock>`
//
// The prefix map is exposed as `store.prefixes` (readonly) so consumers can
// inspect which prefixes are registered, e.g. for building SPARQL dynamically.
//
// Note: Prefixes are NOT the same as TTL @prefix declarations in source files.
// TTL @prefix only applies within that file during parsing. The PrefixMap applies
// to queries at execution time.
// ---------------------------------------------------------------------------

/** Maps short prefix names to full namespace IRIs for SPARQL query expansion. */
export type PrefixMap = Record<string, string>;

// ---------------------------------------------------------------------------
// Source specification
//
// Sources tell ke where to find RDF data to load into the store. A source
// can be a simple file path string or a SourceConfig object with more control.
//
// Simple form (just a path or glob):
//   sources: ["./ontology.ttl", "./data/**/*.ttl"]
//
// Config form (control graph assignment and format):
//   sources: [{ patterns: ["./data/*.ttl"], graph: "urn:pragma:data", format: "turtle" }]
//
// Glob patterns are resolved at store creation time using Node's globSync.
// Each resolved file is read into memory and parsed by Oxigraph.
// ---------------------------------------------------------------------------

/**
 * An RDF serialization a source is written in. `"nquads"` is the one whose
 * statements name their graph.
 */
export type RdfFormat = "turtle" | "ntriples" | "nquads" | "rdfxml";

/**
 * Detailed source configuration. Use when you need to assign sources to a
 * specific named graph or override the format auto-detection.
 */
export interface SourceConfig {
  /** File paths or glob patterns to resolve. Relative paths are resolved from cwd. */
  patterns: string[];

  /**
   * Named graph URI to load these triples into. If omitted, triples go into
   * the default graph. Named graphs enable provenance queries — you can ask
   * "which graph did this triple come from?" using GRAPH clauses. An N-Quads
   * statement that names its graph keeps it; only the statements that name
   * none go here.
   */
  graph?: string;

  /**
   * RDF serialization format. Auto-detected from file extension if omitted.
   * .ttl → turtle, .nt → ntriples, .nq → nquads, .rdf → rdfxml
   */
  format?: RdfFormat;

  /** A file source carries no content: content makes an InlineSource. */
  content?: never;

  /**
   * Files are always checked as they load: only an InlineSource can be
   * `trusted`. To load a file unchecked, read it and pass its text inline.
   */
  trusted?: never;
}

/**
 * Inline RDF content — no filesystem involved. This is the source form for
 * runtimes without fs access (Cloudflare Workers, edge isolates) and for
 * data that ships inside the bundle.
 */
export interface InlineSource {
  /** Raw RDF content (Turtle, N-Triples, N-Quads or RDF/XML as a string). */
  content: string;
  /** Serialization format. Defaults to "turtle". */
  format?: RdfFormat;
  /**
   * Named graph URI to load into (default graph when omitted). An N-Quads
   * statement that names its graph keeps it; only the statements that name
   * none go here.
   */
  graph?: string;
  /**
   * The name the source goes by where the store names one: in the error
   * that refuses a source for the validation graph. A parse error names no
   * source. Default: "inline".
   */
  path?: string;
  /**
   * The caller vouches for the content, and its terms are not checked when
   * it loads: an IRI that is not absolute, which the parser refuses
   * otherwise, is taken as written. The syntax is still parsed, so text that
   * is not in `format` is refused either way. Meant for text the caller
   * wrote with `Store.serialize()` and knows to be unchanged, by a checksum
   * of its own for one. Default: false.
   */
  trusted?: boolean;

  /** An inline source names no files: patterns make a SourceConfig. */
  patterns?: never;
}

/**
 * A source can be a simple file path/glob string, a detailed SourceConfig,
 * or inline content. Simple strings are normalized to
 * `{ patterns: [theString] }` internally.
 */
export type SourceSpec = string | SourceConfig | InlineSource;

// ---------------------------------------------------------------------------
// Store configuration
// ---------------------------------------------------------------------------

/** Configuration object passed to `createStore()`. */
export interface StoreConfig {
  /**
   * The engine the store runs on. Without one, `createStore()` loads
   * Oxigraph's build for Node.
   */
  engine?: Engine;

  /** RDF data sources to load: file paths, globs, SourceConfig objects or inline content. */
  sources: SourceSpec[];

  /**
   * Namespace prefix map. These prefixes are prepended as PREFIX declarations
   * to every SPARQL query. See PrefixMap documentation above for details.
   */
  prefixes?: PrefixMap;

  /**
   * Base directory for resolving relative source paths and glob patterns,
   * those of `Store.validate({ shapes })` included. Defaults to
   * `process.cwd()` as it is when `createStore()` is called.
   */
  cwd?: string;

  /**
   * Whether the store validates its graph against the SHACL shapes in its
   * own sources. Default: "off". See ValidationMode.
   */
  validation?: ValidationMode;
}

/**
 * How a store validates itself.
 *
 * - `"off"`: no validation runs; `store.validation` is undefined and the
 *   validation graph is empty.
 * - `"report"`: when it is made, once the sources are loaded, the store
 *   validates its graph under SHACL 1.2, keeps the run as
 *   `store.validation`, and writes it as a SHACL validation
 *   report into the named graph `VALIDATION_GRAPH`, which is part of the
 *   default graph. The store serves its data whatever the report says: a
 *   shape the validator cannot read, or an identity the platform has no
 *   `crypto.subtle` to compute, makes a failed run (`error` set, no
 *   results), not an exception. No run ever reads a report.
 * - `"enforce"`: validates exactly as `"report"` does, and declares that
 *   the store's data may be served only when its recorded run completed
 *   with no result at `sh:Violation`. The store still answers every query
 *   and still holds its report, so what is broken stays readable; a
 *   consumer that serves the data (a GraphQL schema) reads
 *   `validationMode` and refuses to serve it when the run failed or has
 *   a violation. The promise is only "no violation of the shapes loaded":
 *   the mode makes no field required and needs no particular graph.
 *   Warnings and infos never refuse.
 *
 * Under SHACL 1.2 a run's `conforms` is false as soon as there is any
 * result, a warning or an info included. Only results at `sh:Violation`
 * severity make data invalid; read the severities, not `conforms`, to tell
 * a broken graph from one that only has warnings.
 */
export type ValidationMode = "off" | "report" | "enforce";

// ---------------------------------------------------------------------------
// Query result types
//
// SPARQL has three query forms, each returning a different shape:
//
// SELECT — returns variable bindings (rows of key-value pairs)
//   "Which components are in the global tier?"
//   → { type: "select", variables: ["name"], bindings: [{ name: "Button" }, ...] }
//
// CONSTRUCT — returns triples (an RDF subgraph)
//   "Give me all triples about Button"
//   → { type: "construct", triples: [{ subject: "...", predicate: "...", object: "..." }, ...] }
//
// ASK — returns a boolean
//   "Does Button exist in the ontology?"
//   → { type: "ask", result: true }
//
// The `type` field is a discriminant — you can narrow with `if (result.type === "select")`.
// ---------------------------------------------------------------------------

/** A single RDF triple (subject-predicate-object). */
export interface Triple {
  subject: string;
  predicate: string;
  object: string;
}

// ---------------------------------------------------------------------------
// Term-preserving results
//
// The string forms above are lossy: a NamedNode and a literal whose value
// happens to be an IRI are indistinguishable, and literal datatype/language
// annotations are dropped. Consumers that need the RDF term model — like
// @canonical/ke-graphql's entity loader, which must tell object references
// from string values and group blank-node children — read the parallel
// term-preserving fields (`SelectResult.termBindings`, `ConstructResult.quads`).
//
// Conventions:
// - BlankNode `value` carries the bare label (no "_:" prefix — the prefix is
//   a serialization detail of the string form)
// - Literal `datatype` is omitted for plain xsd:string literals (the default)
// - Literal `language` is present only for language-tagged literals
// ---------------------------------------------------------------------------

/** An RDF term with its kind and literal annotations preserved. */
export type Term =
  | { readonly termType: "NamedNode"; readonly value: string }
  | { readonly termType: "BlankNode"; readonly value: string }
  | {
      readonly termType: "Literal";
      readonly value: string;
      readonly datatype?: string;
      readonly language?: string;
      /** Base direction ("ltr"/"rtl") for RDF 1.2 directional literals. */
      readonly direction?: "ltr" | "rtl";
    };

/**
 * A single RDF triple with term-preserving members. CONSTRUCT results are
 * always in the default graph, so no graph member is exposed.
 */
export interface Quad {
  subject: Term;
  predicate: Term;
  object: Term;
}

/** A SELECT binding row with terms preserved. Keys are variable names. */
export type TermBinding = Record<string, Term>;

/**
 * A single binding row from a SELECT query. Keys are variable names
 * (without the `?` prefix), values are the string representation of
 * the bound RDF term.
 */
export type Binding = Record<string, string>;

/** Result of a SELECT query: variable names and binding rows. */
export interface SelectResult {
  type: "select";
  variables: string[];
  bindings: Binding[];
  /** Term-preserving view of `bindings` (same rows, same order). */
  termBindings: TermBinding[];
}

/** Result of a CONSTRUCT or DESCRIBE query: a set of triples. */
export interface ConstructResult {
  type: "construct";
  triples: Triple[];
  /** Term-preserving view of `triples` (same quads, same order). */
  quads: Quad[];
}

/** Result of an ASK query: a boolean. */
export interface AskResult {
  type: "ask";
  result: boolean;
}

/** Discriminated union of all SPARQL query result types. */
export type QueryResult = SelectResult | ConstructResult | AskResult;

// ---------------------------------------------------------------------------
// Query type inference
//
// These type-level utilities inspect the literal string type of a SPARQL query
// and infer which result type it will produce. This happens entirely at compile
// time — there is zero runtime cost.
//
// Example:
//   const result = await store.query(sparql`SELECT ?name WHERE { ... }`);
//   //    ^? SelectResult  (not QueryResult — TypeScript narrows it)
//
// How it works:
// 1. `sparql\`SELECT ...\`` captures the literal type `"SELECT ..."`
// 2. `SPARQL<"SELECT ...">` carries the string as a type parameter
// 3. `store.query<Q>()` passes Q to `InferQueryResult<Q>`
// 4. `InferQueryResult` strips PREFIX declarations, trims whitespace, and
//    checks if the uppercase string starts with SELECT, CONSTRUCT, or ASK
// 5. The matching result interface is returned as the type
//
// If the query string is dynamic (plain `string`, not a literal), inference
// falls back to the full `QueryResult` union — the consumer must narrow manually.
// ---------------------------------------------------------------------------

/** Recursively strips leading whitespace from a string type. */
type TrimLeft<S extends string> = S extends ` ${infer R}`
  ? TrimLeft<R>
  : S extends `\n${infer R}`
    ? TrimLeft<R>
    : S extends `\t${infer R}`
      ? TrimLeft<R>
      : S extends `\r${infer R}`
        ? TrimLeft<R>
        : S;

/** Checks if the trimmed, uppercased string starts with "SELECT". */
type StartsWithSelect<Q extends string> =
  TrimLeft<Uppercase<Q>> extends `SELECT${string}` ? true : false;

/** Checks if the trimmed, uppercased string starts with "CONSTRUCT". */
type StartsWithConstruct<Q extends string> =
  TrimLeft<Uppercase<Q>> extends `CONSTRUCT${string}` ? true : false;

/** Checks if the trimmed, uppercased string starts with "ASK". */
type StartsWithAsk<Q extends string> =
  TrimLeft<Uppercase<Q>> extends `ASK${string}` ? true : false;

/**
 * Recursively strips PREFIX declarations from the beginning of a query string.
 * SPARQL queries often start with `PREFIX foo: <...>` before the actual verb.
 * This type strips those so we can inspect the verb (SELECT/CONSTRUCT/ASK).
 */
type StripPrefixes<Q extends string> =
  TrimLeft<Uppercase<Q>> extends `PREFIX${string}>${infer Rest}`
    ? StripPrefixes<Rest>
    : Q;

/**
 * Infers the query result type from a SPARQL query string at compile time.
 *
 * - `"SELECT ..."` → `SelectResult`
 * - `"CONSTRUCT ..."` → `ConstructResult`
 * - `"ASK ..."` → `AskResult`
 * - anything else → `QueryResult` (full union, consumer must narrow)
 */
export type InferQueryResult<Q extends string> =
  StartsWithSelect<StripPrefixes<Q>> extends true
    ? SelectResult
    : StartsWithConstruct<StripPrefixes<Q>> extends true
      ? ConstructResult
      : StartsWithAsk<StripPrefixes<Q>> extends true
        ? AskResult
        : QueryResult;

// ---------------------------------------------------------------------------
// Store type
//
// The Store is what consumers interact with after calling `createStore()`.
// It is a thin wrapper around an Oxigraph WASM store with prefix expansion,
// self-validation and N-Quads serialization layered on top. It is whole when
// `createStore()` returns it and does not change afterwards: releasing it
// ends it, and gives it no other content.
// ---------------------------------------------------------------------------

/** What every store has, whatever its validation mode. */
export interface StoreMembers {
  /**
   * Execute a SPARQL query against the store.
   *
   * The return type is narrowed at compile time based on the query string:
   * - `sparql\`SELECT ...\`` → `SelectResult`
   * - `sparql\`CONSTRUCT ...\`` → `ConstructResult`
   * - `sparql\`ASK ...\`` → `AskResult`
   *
   * The default graph is the union of the store's graphs, so triples from
   * every named graph are visible without a GRAPH clause — the validation
   * report of a store that validates itself included (`VALIDATION_GRAPH`;
   * its subjects are IRIs under `urn:ke:validation#` and the blank nodes of
   * its result paths). A query that must read the data only excludes it
   * with `FILTER NOT EXISTS { GRAPH <urn:ke:validation> { ?s ?p ?o } }` on
   * the subject it counts.
   */
  query<Q extends string>(sparql: SPARQL<Q>): Promise<InferQueryResult<Q>>;

  /**
   * Serialize the store's quads as N-Quads, named graphs included, without
   * the validation report the store wrote: a store made from the text
   * validates for itself. The text loads as an inline source of format
   * `"nquads"`. Blank nodes are written under the labels this store gave
   * them, which differ from one store to the next.
   */
  serialize(): string;

  /**
   * The number of quads the store holds.
   *
   * Oxigraph tracks this, so it is a field read rather than a query. The
   * SPARQL equivalent — `SELECT (COUNT(*)) WHERE { ?s ?p ?o }` — is a full
   * scan whose cost grows with the graph, which is a large price for a
   * number the store already knows.
   */
  readonly size: number;

  /**
   * The registered prefix map: a frozen copy of `StoreConfig.prefixes`,
   * taken when the store is made. See PrefixMap documentation.
   */
  readonly prefixes: Readonly<PrefixMap>;

  /**
   * Validate the store's graph against SHACL shapes and return the report.
   *
   * Shapes are compiled to SPARQL and run inside the store, over the union
   * of its graphs. Without `shapes`, the shapes are read from the store
   * itself.
   *
   * @throws When a shape is ill-formed or recursive, when a query fails, or
   * when a blank shape needs an identity and the platform has no
   * `crypto.subtle`: a browser gives it only to a secure context (HTTPS or
   * localhost).
   *
   * @example
   * ```ts
   * const report = await store.validate({ shapes: ["./shapes.ttl"] });
   * if (!report.conforms) console.log(report.results);
   * ```
   */
  validate(options?: ValidateOptions): Promise<ValidationReport>;

  /**
   * Describe, as plain data, the SHACL shapes in the store: what the
   * validator reads from them under the profile, with the shapes'
   * presentation hints. The description and `validate()` read the shapes
   * the same way, so they agree on what is deactivated, conditional or at
   * which severity.
   *
   * @throws When a shape is ill-formed or recursive, or when a blank shape
   * or group needs an identity and the platform has no `crypto.subtle`: a
   * browser gives it only to a secure context (HTTPS or localhost).
   */
  describeShapes(options?: DescribeShapesOptions): Promise<ShapesDescription>;

  /**
   * Release the store: free the memory of its graph at once, where a store
   * that is only dropped keeps it until the JavaScript engine collects the
   * store, which it may never do. A `using` declaration calls this at the
   * end of its block.
   *
   * Releasing ends the store and changes nothing it held. Afterwards
   * `query()`, `validate()`, `describeShapes()`, `serialize()` and `size`
   * throw an error that names the store as released; `prefixes`,
   * `validationMode` and `validation` are plain data made with the store
   * and stay readable. Releasing a store twice does nothing the second
   * time.
   *
   * @example
   * ```ts
   * {
   *   using store = await createStore({ sources: ["./data.ttl"] });
   *   console.log(store.size);
   * } // released here
   * ```
   */
  [Symbol.dispose](): void;
}

/**
 * A store's validation mode and its recorded run, which go together: a
 * store that validates itself holds a run, and a store that does not holds
 * none. Narrowing on `validationMode` narrows `validation`.
 */
export type StoreValidation =
  | {
      /** Validation is off (`StoreConfig.validation` is `"off"` or omitted). */
      readonly validationMode: "off";
      /** A store that does not validate itself records no run. */
      readonly validation: undefined;
    }
  | {
      /**
       * How the store validates itself: `StoreConfig.validation` as it was
       * when the store was made.
       */
      readonly validationMode: Exclude<ValidationMode, "off">;
      /**
       * The store's validation run. It is recorded once, when the store is
       * made, and is the same run the validation graph holds. The run and
       * everything in it are frozen: a write to any part throws. A report
       * `validate()` returns is a new object each time and is not frozen;
       * the report types are read-only for both.
       */
      readonly validation: ValidationReport;
    };

/**
 * The ke store — query, validate, serialize, inspect and release a triple
 * store.
 *
 * `validationMode` tells how the store validates itself and `validation` is
 * the run it recorded: undefined exactly when the mode is `"off"`.
 */
export type Store = StoreMembers & StoreValidation;

// ---------------------------------------------------------------------------
// SHACL validation
//
// `store.validate()` returns a ValidationReport: whether the graph conforms,
// and one ValidationResult per constraint a focus node fails. The shapes are
// read under one profile, chosen once per call: "shacl-1.2" (the default,
// SHACL 1.2 Core) or "shacl-1.0" (the SHACL 1.0 recommendation).
// ---------------------------------------------------------------------------

/** The SHACL version a validation follows. */
export type ShaclProfileName = "shacl-1.2" | "shacl-1.0";

/** A SHACL property path, as read from a property shape's `sh:path`. */
export type ShaclPath =
  | { readonly kind: "predicate"; readonly iri: string }
  | { readonly kind: "inverse"; readonly path: ShaclPath }
  | { readonly kind: "sequence"; readonly paths: readonly ShaclPath[] }
  | { readonly kind: "alternative"; readonly paths: readonly ShaclPath[] }
  | { readonly kind: "zeroOrMore"; readonly path: ShaclPath }
  | { readonly kind: "oneOrMore"; readonly path: ShaclPath }
  | { readonly kind: "zeroOrOne"; readonly path: ShaclPath };

/** Options for `store.validate()`. */
export interface ValidateOptions {
  /**
   * Where the shapes come from, in the same forms as `StoreConfig.sources`.
   * They are loaded apart from the data. Omit to read the shapes from the
   * store itself.
   */
  shapes?: SourceSpec[];

  /** The SHACL version to follow. Default: "shacl-1.2". */
  profile?: ShaclProfileName;

  /**
   * IRIs of the focus nodes to validate. Only results about these nodes are
   * produced; the others are not computed. Blank nodes cannot be named here.
   */
  focus?: string[];

  /**
   * Severity IRIs that make a node non-conforming (SHACL 1.2 only).
   * Default: `sh:Violation`, `sh:Warning` and `sh:Info`.
   */
  conformanceDisallows?: string[];
}

/**
 * One validation result: a constraint a focus node fails. Results and
 * reports are values to read: their members are read-only, down to their
 * terms and paths.
 */
export interface ValidationResult {
  /** The focus node that was validated. */
  readonly focus: Term;
  /** The path of the property shape, or the property a closed shape refuses. */
  readonly path?: ShaclPath;
  /** The value that caused the result, when the component names one. */
  readonly value?: Term;
  /** IRI of the constraint component, e.g. `sh:MinCountConstraintComponent`. */
  readonly component: string;
  /** IRI of the severity, e.g. `sh:Violation`. */
  readonly severity: string;
  /** The shape that declares the constraint. */
  readonly sourceShape: Term;
  /**
   * The shape's stable identity: its IRI, or for a blank-node shape an IRI
   * `urn:ke:shape:<digest>` minted from where it sits and what it says (see
   * `ShapeDescription.id`). Unlike a blank-node label, it is the same in
   * every store made from the same shapes.
   */
  readonly sourceShapeId: string;
  /**
   * The result's IRI in the validation graph, on a recorded run
   * (`store.validation`): one identity for the result as data, as RDF and
   * in GraphQL.
   */
  readonly id?: string;
  /** The `sh:sparql` constraint that produced the result, if any. */
  readonly sourceConstraint?: Term;
  /** Messages copied from the shapes graph (literals). */
  readonly messages: readonly Term[];
}

/** The outcome of a validation. */
export interface ValidationReport {
  /** True when no result has a disallowed severity (SHACL 1.0: no result at all). */
  readonly conforms: boolean;
  /** Every result, ordered by focus node, path, component, value and source shape. */
  readonly results: readonly ValidationResult[];
  /** The profile the shapes were read under. */
  readonly profile: ShaclProfileName;
  /** The disallowed severities, present only when they differ from the default. */
  readonly conformanceDisallows?: readonly string[];
  /**
   * Why the run could not complete, on a recorded run only (an ill-formed
   * or recursive shape, or no `crypto.subtle` to compute an identity with).
   * A failed run has no results and does not conform.
   */
  readonly error?: string;
}

// ---------------------------------------------------------------------------
// Shape descriptions
//
// `store.describeShapes()` returns what the SHACL reader found in the shapes
// graph, as plain data, read by the same code under the same profile as
// `store.validate()`. A consumer that needs to know what the shapes require
// (a schema compiler, a form, a linter) reads this instead of querying the
// SHACL vocabulary itself.
// ---------------------------------------------------------------------------

/** Options for `store.describeShapes()`. */
export interface DescribeShapesOptions {
  /** The SHACL version to read the shapes under. Default: "shacl-1.2". */
  profile?: ShaclProfileName;
  /**
   * Read the shapes from this named graph only (for example
   * `DEFINITIONS_GRAPH`), so that shapes found anywhere else describe
   * nothing. Default: every graph.
   */
  graph?: string;
}

/** How a shape selects its focus nodes. A shape it refers to is named by its stable `id`. */
export type ShapeTarget =
  | { kind: "node"; node: Term }
  | { kind: "class"; class: string }
  | { kind: "subjectsOf"; predicate: string }
  | { kind: "objectsOf"; predicate: string }
  | { kind: "where"; shape: string }
  | { kind: "explicit"; shape: string };

/** One active constraint of a shape, as the validator runs it. */
export interface ConstraintDescription {
  /** IRI of the constraint component, e.g. `sh:MinCountConstraintComponent`. */
  component: string;
  /** The effective severity: a reifier's, else the constraint's, else the shape's. */
  severity: string;
  /**
   * The values of the parameters that declare the constraint, by predicate
   * IRI. An RDF list value (`sh:in`, `sh:or`, …) is given as its members.
   */
  parameters: Record<string, Term[]>;
  /** Keys of the shapes the constraint refers to (`sh:node`, `sh:or` members, …). */
  shapes: string[];
}

/** One shape of the shapes graph. */
export interface ShapeDescription {
  /**
   * The shape's term in N-Triples form, `<iri>` or `_:label`. A blank-node
   * key is stable within one load of the store only.
   */
  key: string;
  term: Term;
  /**
   * The shape's stable identity. A named shape's is its IRI. A blank-node
   * shape's is `urn:ke:shape:<digest>`, a digest of its parents' identities,
   * its path, its targets, its constraints, its messages and its hints,
   * each sorted, so it is the
   * same on every load of the same shapes whatever the order of their
   * triples. Two blank shapes that say the same thing in the same place
   * share a digest and are numbered (`-1`, `-2`, …); being identical, which
   * is which cannot be observed. The identity changes when anything the
   * shape says changes, its messages and hints included.
   */
  id: string;
  /** The path, for a property shape. */
  path?: ShaclPath;
  targets: ShapeTarget[];
  /** Keys of the property shapes it declares through an active `sh:property`. */
  properties: string[];
  /** Keys of the shapes a focus node must conform to for this shape to apply (SHACL 1.2 `sh:condition`). */
  conditions: string[];
  /** Whether the shape is `sh:deactivated`. */
  deactivated: boolean;
  /** The shape's own severity (`sh:severity`, else `sh:Violation`). */
  severity: string;
  /**
   * The active constraints. A constraint switched off by a reifier is
   * absent, exactly as the validator leaves it out.
   */
  constraints: ConstraintDescription[];
  /** `sh:name` values. */
  names: Term[];
  /** `sh:description` values. */
  descriptions: Term[];
  /** `sh:order`, when it is a number. */
  order?: number;
  /** The stable identity of the `sh:group` (see `PropertyGroupDescription.id`). */
  group?: string;
  /** `sh:defaultValue` values. */
  defaultValues: Term[];
  /** Constant `sh:values` (SHACL 1.2). */
  values: Term[];
}

/** A `sh:PropertyGroup` that some shape names. */
export interface PropertyGroupDescription {
  key: string;
  /**
   * The group's stable identity: a named group's IRI; a blank group's
   * `urn:ke:group:<digest>`, a digest of what it says (type, labels,
   * order, names, descriptions), the same on every load whatever
   * its label in the store.
   */
  id: string;
  term: Term;
  /** `rdfs:label` values. */
  labels: Term[];
  /** `sh:order`, when it is a number. */
  order?: number;
}

/** What `store.describeShapes()` returns. */
export interface ShapesDescription {
  /** The profile the shapes were read under. */
  profile: ShaclProfileName;
  /** Every shape, ordered by its stable identity (`id`). */
  shapes: ShapeDescription[];
  /** Every group a shape names: named ones by IRI, then blank ones by their labels and identities. */
  groups: PropertyGroupDescription[];
}

/** A validation result put into words, by `describeValidationResult()`. */
export interface ResultDescription {
  /** The focus node: a prefixed name, an IRI, or "a blank node". */
  thing: string;
  /** The result path in SPARQL syntax with prefixed names, when the result has one. */
  property?: string;
  /** The shape's `sh:message`, else a sentence that names the thing and the property. */
  message: string;
}
