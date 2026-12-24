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
// 2. The store saves a shallow copy of this map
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
 * Detailed source configuration. Use when you need to assign sources to a
 * specific named graph or override the format auto-detection.
 */
export interface SourceConfig {
  /** File paths or glob patterns to resolve. Relative paths are resolved from cwd. */
  patterns: string[];

  /**
   * Named graph URI to load these triples into. If omitted, triples go into
   * the default graph. Named graphs enable provenance queries — you can ask
   * "which graph did this triple come from?" using GRAPH clauses.
   */
  graph?: string;

  /**
   * RDF serialization format. Auto-detected from file extension if omitted.
   * .ttl → turtle, .nt → ntriples, .rdf → rdfxml
   */
  format?: "turtle" | "ntriples" | "rdfxml";
}

/**
 * Inline RDF content — no filesystem involved. This is the source form for
 * runtimes without fs access (Cloudflare Workers, edge isolates) and for
 * data that ships inside the bundle.
 */
export interface InlineSource {
  /** Raw RDF content (TTL, N-Triples, or RDF/XML as a string). */
  content: string;
  /** Serialization format. Defaults to "turtle". */
  format?: "turtle" | "ntriples" | "rdfxml";
  /** Named graph URI to load into (default graph when omitted). */
  graph?: string;
  /** Label for diagnostics and plugin onLoad hooks. Default: "inline". */
  path?: string;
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
  /** RDF data sources to load. File paths, globs, or SourceConfig objects. */
  sources: SourceSpec[];

  /**
   * Plugin chain. Plugins are called in array order for each lifecycle event.
   * Each plugin may expose its own API via `onReady`; the array is typed over
   * `unknown` so a plugin that returns a typed API and one that returns nothing
   * coexist in the same chain.
   */
  plugins?: Plugin<unknown>[];

  /**
   * Namespace prefix map. These prefixes are prepended as PREFIX declarations
   * to every SPARQL query. See PrefixMap documentation above for details.
   */
  prefixes?: PrefixMap;

  /**
   * File path for serialized store cache (N-Quads format).
   * If provided, the store will:
   * 1. On first boot: load sources normally, then serialize to this path
   * 2. On subsequent boots: load from cache (skipping source resolution)
   * This dramatically speeds up boot time for large datasets.
   * Use `store.reload({ force: true })` to bypass the cache.
   *
   * A `${cache}.sha256` sidecar file is written beside the cache; the cache
   * loads without parser validation only when the checksum verifies.
   */
  cache?: string;

  /**
   * A dump to make the store from: the text `Store.dump()` returned. It is
   * loaded before `sources`, and the store holds both. A dump that is not
   * N-Quads makes `createStore()` reject.
   */
  dump?: StoreDump;

  /**
   * Base directory for resolving relative source paths and glob patterns.
   * Defaults to `process.cwd()` if omitted.
   */
  cwd?: string;

  /**
   * Whether the store validates its graph against the SHACL shapes in its
   * own sources. Default: "off". See ValidationMode.
   */
  validation?: ValidationMode;
}

/**
 * A store's content as text, to make another store from. The caller keeps
 * it wherever it likes (a file, a bundle, a response body): the store reads
 * and writes no file for it.
 */
export interface StoreDump {
  /** The store's quads as N-Quads: the text `Store.dump()` returned. */
  nquads: string;

  /**
   * The SHA-256 of `nquads`, in lowercase hex. A dump holds whatever its
   * store held, which includes terms the N-Quads parser refuses (an IRI
   * that is not absolute, for one). When the checksum matches, the text is
   * proven to be the one that was hashed, and it is loaded without those
   * checks. Without a checksum, or with one that does not match, the text
   * is parsed strictly, as a source is.
   */
  sha256?: string;
}

/**
 * How a store validates itself.
 *
 * - `"off"`: no validation runs; `store.validation` is undefined and the
 *   validation graph is empty.
 * - `"report"`: after every load and reload, once the plugins' `onReady`
 *   or `onReload` ran, the store validates its graph under SHACL 1.2, keeps
 *   the run as `store.validation`, and writes it as a SHACL validation
 *   report into the named graph `VALIDATION_GRAPH`, which is part of the
 *   default graph. The store serves its data whatever the report says: a
 *   shape the validator cannot read makes a failed run (`error` set, no
 *   results), not an exception. No run ever reads a previous report.
 * - `"enforce"`: validates exactly as `"report"` does, and declares that
 *   the store's data may be served only while its latest run completed
 *   with no result at `sh:Violation`. The store still answers every query
 *   and still holds its report, so what is broken stays readable; a
 *   consumer that serves the data (a GraphQL schema) reads
 *   `validationMode` and refuses to serve it while the run failed or has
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
// Resolved source (internal, but exposed for plugins)
// ---------------------------------------------------------------------------

/**
 * A source after glob resolution and file reading. This is what plugins
 * receive in their `onLoad` hook — the file has been read but not yet
 * parsed by Oxigraph. A plugin could modify `content` to transform TTL
 * before loading, or log `path` for diagnostics.
 */
export interface ResolvedSource {
  /** Absolute file path, or a diagnostic label (e.g. "inline:0") for inline sources. */
  path: string;

  /** Named graph this source will be loaded into, if specified. */
  graph?: string;

  /** Detected or specified RDF format. */
  format: "turtle" | "ntriples" | "rdfxml";

  /** The raw file content (TTL, N-Triples, or RDF/XML as a string). */
  content: string;
}

// ---------------------------------------------------------------------------
// Reload options
// ---------------------------------------------------------------------------

export interface ReloadOptions {
  /**
   * When true, bypasses the cache and re-reads all sources from disk.
   * When false (default), uses the cache if available.
   */
  force?: boolean;
}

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
  | { termType: "NamedNode"; value: string }
  | { termType: "BlankNode"; value: string }
  | {
      termType: "Literal";
      value: string;
      datatype?: string;
      language?: string;
      /** Base direction ("ltr"/"rtl") for RDF 1.2 directional literals. */
      direction?: "ltr" | "rtl";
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
// Plugin context
//
// A privileged handle passed to plugin lifecycle hooks that need store access.
// It provides read access via `query()` and controlled write access via
// `update()` and `load()`. This is NOT the public Store — it deliberately
// omits `reload()` and `dispose()` to prevent infinite loops and misuse.
//
// Plugins should NOT store references to this context beyond the hook
// invocation — it is scoped to the lifecycle event.
// ---------------------------------------------------------------------------

/**
 * A context object passed to plugin lifecycle hooks that need store access.
 * Provides read access via `query()` and controlled write access via
 * `update()` and `load()`.
 */
export interface PluginContext {
  /** Execute a read-only SPARQL query (same semantics as Store.query). */
  query<Q extends string>(sparql: SPARQL<Q>): Promise<InferQueryResult<Q>>;

  /**
   * Execute a SPARQL UPDATE operation (INSERT DATA, DELETE DATA, etc.).
   * Use for injecting computed triples into the store.
   */
  update(sparql: string): void;

  /**
   * Load raw RDF content into the store, optionally into a named graph.
   * Equivalent to loading a source file but from a string.
   */
  load(
    content: string,
    options?: {
      format?: "turtle" | "ntriples" | "rdfxml";
      graph?: string;
    },
  ): void;

  /** The registered prefix map (readonly). */
  prefixes: Readonly<PrefixMap>;

  /** Describe the SHACL shapes in the store (same semantics as Store.describeShapes). */
  describeShapes(options?: DescribeShapesOptions): Promise<ShapesDescription>;

  /** How the store validates itself (same as Store.validationMode). */
  readonly validationMode: ValidationMode;
}

// ---------------------------------------------------------------------------
// Plugin interface
//
// Plugins hook into store lifecycle events, called in array order:
//
// 1. onLoad(source)   — per source file, after reading, before Oxigraph parse.
// 2. onReady(ctx)     — once after ALL sources loaded. Store is queryable.
//                       Return a value to expose it as the plugin's API.
// 3. onQuery(sparql)  — before each query. Return modified string or void.
// 4. onResult(result) — after each query. Return modified result or void.
// 5. onReload(ctx)    — after a reload() completes. Same as onReady.
// 6. onDispose()      — on store disposal. Runs in reverse plugin order.
//
// The generic `TApi` parameter types the return value of `onReady` and
// `onReload`. The returned value is stored and accessible to consumers via
// `store.api<TApi>("pluginName")`. Defaults to `void` — existing plugins
// that don't return anything continue to work unchanged.
// ---------------------------------------------------------------------------

/** A ke plugin that hooks into store lifecycle events. */
export interface Plugin<TApi = void> {
  /** Unique name for this plugin. Used for error attribution and API lookup. */
  name: string;

  /**
   * Called for each source file after reading, before Oxigraph parsing.
   * Receives both the resolved source and the plugin context.
   */
  onLoad?(source: ResolvedSource, ctx: PluginContext): Promise<void> | void;

  /**
   * Called once after ALL sources have been loaded and parsed.
   * The store is fully populated and queryable. Use `ctx.update()` or
   * `ctx.load()` to inject computed triples.
   *
   * Return a value to expose it as the plugin's API via `store.api()`.
   */
  onReady?(ctx: PluginContext): Promise<TApi> | TApi | undefined;

  /**
   * Called before query execution. Receives the query string
   * (with prefixes expanded) and the plugin context.
   * Return a modified query string, or undefined.
   */
  onQuery?(sparql: string, ctx: PluginContext): string | undefined;

  /**
   * Called after query execution. Receives the parsed result
   * and the plugin context. Return a modified result, or undefined.
   */
  onResult?(result: QueryResult, ctx: PluginContext): QueryResult | undefined;

  /**
   * Called after a `reload()` completes and all sources are re-loaded.
   * Same capabilities as `onReady`. Returned value replaces the plugin API.
   */
  onReload?(ctx: PluginContext): Promise<TApi> | TApi | undefined;

  /** Called when the store is disposed. Use for cleanup (timers, handles). */
  onDispose?(): void;
}

// ---------------------------------------------------------------------------
// Store interface
//
// The Store is what consumers interact with after calling `createStore()`.
// It is a thin wrapper around an Oxigraph WASM store with prefix expansion,
// plugin hooks, and cache support layered on top.
// ---------------------------------------------------------------------------

/** The ke store — query, reload, and inspect a triple store. */
export interface Store {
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
   * Reload the store from its configured sources.
   * Clears all triples and re-reads source files.
   * Pass `{ force: true }` to bypass the cache.
   */
  reload(options?: ReloadOptions): Promise<void>;

  /**
   * Serialize the store's quads as N-Quads, named graphs included, without
   * the validation graph: a store made from the text (`StoreConfig.dump`)
   * runs its own validation. Blank nodes are written under the labels this
   * store gave them, which differ from one store to the next.
   */
  dump(): string;

  /**
   * Dispose the store and release resources.
   * The store should not be used after calling dispose().
   */
  dispose(): void;

  /**
   * The number of quads the store holds.
   *
   * Oxigraph tracks this, so it is a field read rather than a query. The
   * SPARQL equivalent — `SELECT (COUNT(*)) WHERE { ?s ?p ?o }` — is a full
   * scan whose cost grows with the graph, which is a large price for a
   * number the store already knows.
   */
  readonly size: number;

  /** The registered prefix map (readonly). See PrefixMap documentation. */
  prefixes: Readonly<PrefixMap>;

  /**
   * Access a plugin's exposed API by plugin name.
   * Returns undefined if the plugin doesn't exist or didn't expose an API.
   *
   * @example
   * ```ts
   * const stats = store.api<StatsApi>("stats");
   * if (stats) {
   *   const counts = stats.getCounts();
   * }
   * ```
   */
  api<T = unknown>(pluginName: string): T | undefined;

  /**
   * Validate the store's graph against SHACL shapes and return the report.
   *
   * Shapes are compiled to SPARQL and run inside the store, over the union
   * of its graphs. Without `shapes`, the shapes are read from the store
   * itself. Recursive shapes are refused with an error, and so is any input
   * the profile cannot validate (an ill-formed shape, a failing query).
   *
   * @example
   * ```ts
   * const report = await store.validate({ shapes: ["./shapes.ttl"] });
   * if (!report.conforms) console.log(report.results);
   * ```
   */
  validate(options?: ValidateOptions): Promise<ValidationReport>;

  /**
   * The latest validation run when the store validates itself
   * (`StoreConfig.validation` is `"report"` or `"enforce"`); undefined when
   * validation is off. During a reload it is the run of the graph still
   * served, until the new graph is swapped in with its own run. It is the
   * same run the validation graph holds.
   */
  readonly validation: ValidationReport | undefined;

  /** How the store validates itself: `StoreConfig.validation`, else `"off"`. */
  readonly validationMode: ValidationMode;

  /**
   * Describe, as plain data, the SHACL shapes in the store: what the
   * validator reads from them under the profile, with the shapes'
   * presentation hints. The description and `validate()` read the shapes
   * the same way, so they agree on what is deactivated, conditional or at
   * which severity.
   *
   * @throws When a shape is ill-formed or recursive.
   */
  describeShapes(options?: DescribeShapesOptions): Promise<ShapesDescription>;
}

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
  | { kind: "predicate"; iri: string }
  | { kind: "inverse"; path: ShaclPath }
  | { kind: "sequence"; paths: ShaclPath[] }
  | { kind: "alternative"; paths: ShaclPath[] }
  | { kind: "zeroOrMore"; path: ShaclPath }
  | { kind: "oneOrMore"; path: ShaclPath }
  | { kind: "zeroOrOne"; path: ShaclPath };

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

/** One validation result: a constraint a focus node fails. */
export interface ValidationResult {
  /** The focus node that was validated. */
  focus: Term;
  /** The path of the property shape, or the property a closed shape refuses. */
  path?: ShaclPath;
  /** The value that caused the result, when the component names one. */
  value?: Term;
  /** IRI of the constraint component, e.g. `sh:MinCountConstraintComponent`. */
  component: string;
  /** IRI of the severity, e.g. `sh:Violation`. */
  severity: string;
  /** The shape that declares the constraint. */
  sourceShape: Term;
  /**
   * The shape's stable identity: its IRI, or for a blank-node shape an IRI
   * `urn:ke:shape:<digest>` minted from where it sits and what it says (see
   * `ShapeDescription.id`). Unlike a blank-node label, it survives a reload.
   */
  sourceShapeId: string;
  /**
   * The result's IRI in the validation graph, on a recorded run
   * (`store.validation`): one identity for the result as data, as RDF and
   * in GraphQL.
   */
  id?: string;
  /** The `sh:sparql` constraint that produced the result, if any. */
  sourceConstraint?: Term;
  /** Messages copied from the shapes graph (literals). */
  messages: Term[];
}

/** The outcome of a validation. */
export interface ValidationReport {
  /** True when no result has a disallowed severity (SHACL 1.0: no result at all). */
  conforms: boolean;
  /** Every result, ordered by focus node, path, component, value and source shape. */
  results: ValidationResult[];
  /** The profile the shapes were read under. */
  profile: ShaclProfileName;
  /** The disallowed severities, present only when they differ from the default. */
  conformanceDisallows?: string[];
  /**
   * Why the run could not complete, on a recorded run only (an ill-formed
   * or recursive shape). A failed run has no results and does not conform.
   */
  error?: string;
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
