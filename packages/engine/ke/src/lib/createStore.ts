// =============================================================================
// @canonical/ke — Store creation and implementation
//
// This is the core of ke. The `createStore()` function is the sole entry point.
// It boots an Oxigraph WASM triple store, loads RDF sources, wires
// up plugins and prefixes, and returns a Store interface.
//
// Architecture:
//   createStore(config) → [load Oxigraph WASM] → [resolve sources] → [parse TTL]
//     → [run onLoad plugins] → [run onReady plugins] → [write cache] → KeStore
//
// The KeStore class wraps the Oxigraph Store with:
//   - Automatic prefix expansion (PREFIX declarations prepended to queries)
//   - Plugin hooks (onLoad, onReady, onQuery, onResult, onReload, onDispose)
//   - Query result parsing into discriminated union types
//   - Named graph support via use_default_graph_as_union
//   - N-Quads cache for fast subsequent boots
//   - Plugin API exposure via store.api()
// =============================================================================

import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, resolve } from "node:path";
import {
  createReportTriples,
  describeShapes,
  mintResultIds,
  VALIDATION_GRAPH,
  validateGraph,
} from "./shacl/index.js";
import type { SelectRunner } from "./shacl/types.js";
import type {
  AskResult,
  Binding,
  ConstructResult,
  DescribeShapesOptions,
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
  ShapesDescription,
  SourceConfig,
  SourceSpec,
  SPARQL,
  Store,
  StoreConfig,
  StoreDump,
  Term,
  TermBinding,
  Triple,
  ValidateOptions,
  ValidationMode,
  ValidationReport,
} from "./types.js";

// ---------------------------------------------------------------------------
// Oxigraph type aliases
//
// We import Oxigraph's types via `import("oxigraph")` to avoid pulling the
// WASM module at import time. Oxigraph is loaded dynamically in createStore().
// ---------------------------------------------------------------------------

type OxTerm = import("oxigraph").Term;
type OxQuad = import("oxigraph").Quad;
type OxNamedNode = import("oxigraph").NamedNode;
type OxStore = import("oxigraph").Store;
type Oxigraph = typeof import("oxigraph");

// ---------------------------------------------------------------------------
// Format mapping
//
// Maps ke's format names to the MIME types that Oxigraph's load() expects.
// Oxigraph uses MIME types internally; we expose friendlier names in the API.
// ---------------------------------------------------------------------------

type RdfFormat = "turtle" | "ntriples" | "rdfxml";

const FORMAT_MIME: Record<RdfFormat, string> = {
  turtle: "text/turtle",
  ntriples: "application/n-triples",
  rdfxml: "application/rdf+xml",
};

/** Resolve a format key to its MIME type. */
function toMimeType(format: RdfFormat): string {
  return FORMAT_MIME[format];
}

/**
 * Infer the RDF serialization format from a file's extension.
 * Defaults to Turtle (.ttl) for unknown extensions — Turtle is the most
 * common format in the design system data.
 */
function inferFormat(filePath: string): "turtle" | "ntriples" | "rdfxml" {
  const ext = extname(filePath).toLowerCase();
  switch (ext) {
    case ".nt":
    case ".ntriples":
      return "ntriples";
    case ".rdf":
    case ".xml":
    case ".rdfxml":
      return "rdfxml";
    default:
      return "turtle";
  }
}

// ---------------------------------------------------------------------------
// Source resolution
//
// Sources go through two stages:
// 1. Normalize: convert string shortcuts to SourceConfig objects
// 2. Resolve: expand glob patterns to file paths, read file contents
//
// The result is an array of ResolvedSource objects — each containing the
// file content as a string, ready to be parsed by Oxigraph.
// ---------------------------------------------------------------------------

/** Inline sources carry their content directly — no glob/file resolution. */
function isInlineSource(spec: SourceSpec): spec is InlineSource {
  return typeof spec !== "string" && "content" in spec;
}

/** Convert a path/glob SourceSpec to a normalized SourceConfig. */
function normalizeSource(spec: string | SourceConfig): SourceConfig {
  if (typeof spec === "string") {
    return { patterns: [spec] };
  }
  return spec;
}

/**
 * Resolve an array of file path patterns (literal paths or globs) to
 * absolute file paths. Non-existent literal paths are silently skipped.
 *
 * @note Impure — reads filesystem to resolve glob patterns and check existence.
 */
function resolveGlobsSync(patterns: string[], cwd: string): string[] {
  const files: string[] = [];
  for (const pattern of patterns) {
    // Detect glob patterns by the presence of wildcard characters
    if (
      pattern.includes("*") ||
      pattern.includes("?") ||
      pattern.includes("[")
    ) {
      for (const file of globSync(pattern, { cwd })) {
        files.push(resolve(cwd, file));
      }
    } else {
      // Literal file path — resolve to absolute and verify it exists
      const absPath = resolve(cwd, pattern);
      if (existsSync(absPath)) {
        files.push(absPath);
      }
    }
  }
  return files;
}

/**
 * Resolve all source specs to their file contents. Each source's glob patterns
 * are expanded, files are read from disk, and format is inferred or applied.
 *
 * @note Impure — reads file contents from disk.
 */
function resolveSources(specs: SourceSpec[], cwd: string): ResolvedSource[] {
  const resolved: ResolvedSource[] = [];
  let inlineIndex = 0;

  for (const spec of specs) {
    assertNotValidationGraph(
      typeof spec === "string" ? undefined : spec.graph,
      `the source ${isInlineSource(spec) ? (spec.path ?? "inline") : normalizeSource(spec).patterns.join(", ")}`,
    );
    if (isInlineSource(spec)) {
      resolved.push({
        path: spec.path ?? `inline:${inlineIndex++}`,
        graph: spec.graph,
        format: spec.format ?? "turtle",
        content: spec.content,
      });
      continue;
    }
    const config = normalizeSource(spec);
    const files = resolveGlobsSync(config.patterns, cwd);

    for (const filePath of files) {
      const format = config.format ?? inferFormat(filePath);
      const content = readFileSync(filePath, "utf-8");

      resolved.push({
        path: filePath,
        graph: config.graph,
        format,
        content,
      });
    }
  }

  return resolved;
}

// ---------------------------------------------------------------------------
// Query result parsing
//
// Instead of parsing the SPARQL query string to determine the query form
// (SELECT/CONSTRUCT/ASK), we inspect the shape of Oxigraph's return value.
// This is robust — no regex, no parsing, no edge cases with # in IRIs or
// PREFIX declarations.
//
// Oxigraph returns:
// - boolean → ASK query
// - Array of Map<string, Term> → SELECT query
// - Array of Quad (objects with .subject) → CONSTRUCT or DESCRIBE query
// - string → when results_format is specified (we don't use this)
//
// parseRawResult() is used by both KeStore.query() and PluginContext.query()
// to avoid duplicating the detection + conversion logic.
// ---------------------------------------------------------------------------

/**
 * Parse Oxigraph's raw query result into ke's discriminated union type.
 * Detects the result type by inspecting the return value shape, then
 * converts RDF/JS terms to plain strings.
 */
function parseRawResult(rawResult: unknown): QueryResult {
  // ASK queries return a boolean
  if (typeof rawResult === "boolean") {
    return { type: "ask", result: rawResult } satisfies AskResult;
  }

  // SELECT and CONSTRUCT both return arrays, but with different element types.
  // After the boolean check, Oxigraph always returns an array.
  const resultArray = rawResult as unknown[];

  // Empty result — could be either. Default to select (more common).
  if (resultArray.length === 0) {
    return {
      type: "select",
      variables: [],
      bindings: [],
      termBindings: [],
    } satisfies SelectResult;
  }

  // SELECT returns Map<string, Term> entries
  if (resultArray[0] instanceof Map) {
    const bindings = resultArray as Map<string, OxTerm>[];
    const variables: string[] = Array.from(
      (bindings[0] as (typeof bindings)[number]).keys(),
    );
    const mappedBindings: Binding[] = [];
    const termBindings: TermBinding[] = [];
    for (const binding of bindings) {
      const obj: Binding = {};
      const termObj: TermBinding = {};
      for (const [key, value] of binding) {
        obj[key] = termToString(value);
        termObj[key] = toTerm(value);
        freeTerm(value);
      }
      mappedBindings.push(obj);
      termBindings.push(termObj);
    }
    return {
      type: "select",
      variables,
      bindings: mappedBindings,
      termBindings,
    } satisfies SelectResult;
  }

  // CONSTRUCT/DESCRIBE returns Quad objects (have a .subject property).
  // After ruling out Map[], the remaining array type is always Quad[].
  const oxQuads = resultArray as OxQuad[];
  const triples: Triple[] = [];
  const quads: Quad[] = [];
  for (const quad of oxQuads) {
    // Each accessor returns a new WebAssembly term: read each once.
    const subject = quad.subject;
    const predicate = quad.predicate;
    const object = quad.object;
    triples.push({
      subject: termToString(subject),
      predicate: termToString(predicate),
      object: termToString(object),
    });
    quads.push({
      subject: toTerm(subject),
      predicate: toTerm(predicate),
      object: toTerm(object),
    });
    for (const term of [subject, predicate, object, quad]) freeTerm(term);
  }
  return { type: "construct", triples, quads } satisfies ConstructResult;
}

// ---------------------------------------------------------------------------
// Prefix expansion
//
// Before each query, we prepend PREFIX declarations from the store's PrefixMap.
// This allows queries to use short prefixed names (ds:UIBlock) without
// manually writing PREFIX declarations each time.
//
// Important: this prepends unconditionally. If the query already declares
// a prefix, the duplicate is harmless — SPARQL allows redeclaration, and
// the last declaration wins. In practice, queries using the sparql`` tagged
// template don't include their own PREFIX declarations.
// ---------------------------------------------------------------------------

/**
 * Prepend PREFIX declarations from the prefix map to a SPARQL query string.
 * If the prefix map is empty, returns the query unchanged.
 */
function expandPrefixes(queryStr: string, prefixes: PrefixMap): string {
  const prefixDeclarations = Object.entries(prefixes)
    .map(([prefix, iri]) => `PREFIX ${prefix}: <${iri}>`)
    .join("\n");

  if (prefixDeclarations.length > 0) {
    return `${prefixDeclarations}\n${queryStr}`;
  }
  return queryStr;
}

// ---------------------------------------------------------------------------
// RDF/JS term conversion
//
// Oxigraph returns RDF/JS-compatible term objects (NamedNode, Literal,
// BlankNode). We convert these to plain strings for the ke API — consumers
// don't need to know about the RDF/JS term model.
// ---------------------------------------------------------------------------

/**
 * Free the WebAssembly memory behind an Oxigraph term or quad once it has
 * been read into a plain value. Oxigraph frees an object it handed out
 * only when a finalizer runs, which waits for a turn of the event loop:
 * the thousands of terms a validation run reads would otherwise pile up
 * across back-to-back reloads.
 *
 * @note Impure — the term must not be read again.
 */
function freeTerm(term: unknown): void {
  (term as { free(): void }).free();
}

/**
 * Convert an Oxigraph RDF/JS term to its string representation.
 * - NamedNode → the IRI string (e.g., "http://schema.org/name")
 * - Literal → the lexical value (e.g., "Alice", "42")
 * - BlankNode → "_:" prefixed (e.g., "_:b0")
 */
function termToString(term: OxTerm): string {
  if (term.termType === "BlankNode") {
    return `_:${term.value}`;
  }
  return term.value;
}

/** xsd:string is the implicit datatype of plain literals — omitted from Term. */
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
/** rdf:langString is implied by the presence of a language tag — omitted. */
const RDF_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";
const RDF_DIR_LANG_STRING =
  "http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString";

/**
 * Convert an Oxigraph RDF/JS term to ke's term-preserving form (see types.ts).
 * Unlike termToString, this keeps the term kind and, for literals, the
 * datatype IRI and language tag — required by consumers that must distinguish
 * object references from string values (e.g. @canonical/ke-graphql).
 */
function toTerm(term: OxTerm): Term {
  if (term.termType === "BlankNode") {
    return { termType: "BlankNode", value: term.value };
  }
  if (term.termType === "Literal") {
    const literal: Term = { termType: "Literal", value: term.value };
    // Every Oxigraph literal has a datatype, read as a new term.
    const datatypeTerm = (term as { datatype: OxNamedNode }).datatype;
    const datatype = datatypeTerm.value;
    freeTerm(datatypeTerm);
    // xsd:string, rdf:langString and rdf:dirLangString are implied by the
    // language/direction tags — omit them to keep the term canonical.
    if (
      datatype &&
      datatype !== XSD_STRING &&
      datatype !== RDF_LANG_STRING &&
      datatype !== RDF_DIR_LANG_STRING
    ) {
      literal.datatype = datatype;
    }
    const language = (term as { language?: string }).language;
    if (language) {
      literal.language = language;
    }
    const direction = (term as { direction?: string }).direction;
    if (direction) {
      literal.direction = direction as "ltr" | "rtl";
    }
    return literal;
  }
  // The remaining case is NamedNode. Variable / DefaultGraph / quoted-triple
  // terms do not occur in SELECT bindings or CONSTRUCT subject/predicate/object,
  // so they never reach here (termToString shares this assumption).
  return { termType: "NamedNode", value: term.value };
}

// ---------------------------------------------------------------------------
// Validation graph
//
// The store's default graph is always the union of its graphs, the
// validation graph included, so a query reads results beside the data
// whether or not it names the graph, at no cost to any other query.
//
// No validation run ever sees the report. A recorded run (boot, reload,
// the cache path of reload) validates a graph that holds no report yet. A run by hand, store.validate(), takes the report's quads out
// and puts the same quads back around the validation, which is
// synchronous: no other code, and so no query, runs between the two, so
// nothing can observe the missing report. The engine only ever removes
// triples it wrote in the validation graph, and a source may not load
// into it.
// ---------------------------------------------------------------------------

/** The validation graph of a store, as the engine wrote it. */
interface ReportGraph {
  /** Write a run's triples into the graph's report, which holds none yet. */
  write(run: ValidationReport): void;
  /** Run a synchronous `read` with the report's quads out of the store, then put them back. */
  without<T>(read: () => T): T;
  /** The number of quads the report holds. */
  readonly size: number;
}

/** An RDF/JS term or quad as a plain object, which Oxigraph reads as one of its own. */
type PlainTerm = {
  termType: string;
  value: string;
  language?: string;
  direction?: string;
  datatype?: PlainTerm;
};

/** A named node as a plain RDF/JS object. */
const plainNamedNode = (value: string): PlainTerm => ({
  termType: "NamedNode",
  value,
});

/**
 * Convert ke's term form to an RDF/JS term as a plain object. Oxigraph
 * reads a plain object field by field, while one of its own terms or quads
 * makes it allocate a WebAssembly copy of every part it reads, which only
 * a finalizer frees: the report is added and removed as plain objects.
 */
function toPlainTerm(term: Term): PlainTerm {
  if (term.termType !== "Literal") {
    return { termType: term.termType, value: term.value };
  }
  if (term.language) {
    return {
      termType: "Literal",
      value: term.value,
      language: term.language,
      ...(term.direction ? { direction: term.direction } : {}),
      datatype: plainNamedNode(
        term.direction ? RDF_DIR_LANG_STRING : RDF_LANG_STRING,
      ),
    };
  }
  return {
    termType: "Literal",
    value: term.value,
    language: "",
    datatype: plainNamedNode(term.datatype ?? XSD_STRING),
  };
}

/**
 * Create the validation graph of an Oxigraph store.
 *
 * @note Impure — writes the validation graph of the store.
 */
function createReportGraph(oxStore: OxStore): ReportGraph {
  let quads: OxQuad[] = [];
  const graph = plainNamedNode(VALIDATION_GRAPH);
  return {
    without(read) {
      for (const quad of quads) oxStore.delete(quad);
      try {
        return read();
      } finally {
        for (const quad of quads) oxStore.add(quad);
      }
    },
    write(run) {
      // A graph is validated once, when it is built: its report is new.
      quads = createReportTriples(run).map(
        (triple) =>
          ({
            termType: "Quad",
            value: "",
            subject: toPlainTerm(triple.subject),
            predicate: toPlainTerm(triple.predicate),
            object: toPlainTerm(triple.object),
            graph,
          }) as unknown as OxQuad,
      );
      for (const quad of quads) oxStore.add(quad);
    },
    get size() {
      return quads.length;
    },
  };
}

/**
 * Release a graph's memory (Oxigraph's WebAssembly store is not collected).
 *
 * @note Impure — frees the store; it must not be read again.
 */
function release(graph: OxStore): void {
  (graph as unknown as { free(): void }).free();
}

/**
 * Refuse a source that would load into the validation graph, which belongs
 * to the engine.
 *
 * @throws When the graph is the validation graph.
 */
function assertNotValidationGraph(graph: string | undefined, label: string) {
  if (graph === VALIDATION_GRAPH) {
    throw new Error(
      `ke: ${label} cannot load into ${VALIDATION_GRAPH}: that graph holds the store's validation report`,
    );
  }
}

// ---------------------------------------------------------------------------
// Plugin context
//
// A PluginContext is a privileged handle given to plugin lifecycle hooks.
// It wraps the Oxigraph store and exposes query + controlled write access
// without exposing reload/dispose (which would cause infinite loops).
//
// The context's query() does NOT run onQuery/onResult hooks — plugin queries
// bypass other plugins to avoid surprising cross-talk.
// ---------------------------------------------------------------------------

/**
 * Create a PluginContext over the graph `graph()` names: the store's
 * current graph, or a graph a reload is building until it is swapped in;
 * a context never reads a graph the store has released.
 * Used by onLoad, onReady, onReload, onQuery, and onResult hooks.
 */
function createPluginContext(
  graph: () => OxStore,
  oxNamedNode: (value: string) => OxNamedNode,
  prefixes: PrefixMap,
  validationMode: ValidationMode,
): PluginContext {
  return {
    validationMode,

    async query<Q extends string>(
      sparqlQuery: SPARQL<Q>,
    ): Promise<InferQueryResult<Q>> {
      let queryStr = sparqlQuery as string;
      queryStr = expandPrefixes(queryStr, prefixes);

      const rawResult = graph().query(queryStr, {
        use_default_graph_as_union: true,
      });

      return parseRawResult(rawResult) as InferQueryResult<Q>;
    },

    update(sparql: string): void {
      graph().update(sparql);
    },

    load(
      content: string,
      options?: {
        format?: "turtle" | "ntriples" | "rdfxml";
        graph?: string;
      },
    ): void {
      assertNotValidationGraph(options?.graph, "ctx.load()");
      const mimeType = toMimeType(options?.format ?? "turtle");
      if (options?.graph) {
        graph().load(content, {
          format: mimeType,
          to_graph_name: oxNamedNode(options.graph),
        });
      } else {
        graph().load(content, { format: mimeType });
      }
    },

    prefixes,

    async describeShapes(options?: DescribeShapesOptions) {
      return describeShapes(createSelectRunner(graph()), options);
    },
  };
}

// ---------------------------------------------------------------------------
// KeStore — the internal Store implementation
// ---------------------------------------------------------------------------

/**
 * Internal Store implementation wrapping an Oxigraph WASM store.
 *
 * This class is not exported — consumers interact with the Store interface.
 * createStore() is the only way to create an instance.
 */
class KeStore implements Store {
  private oxStore: OxStore;
  private config: StoreConfig;
  private _prefixes: PrefixMap;
  private plugins: Plugin<unknown>[];
  private oxNamedNode: (value: string) => OxNamedNode;
  private oxigraph: Oxigraph;
  private pluginApis: Map<string, unknown>;
  private report: ReportGraph;
  private run: ValidationReport | undefined;
  /** Counts reloads, so a reload a newer one overtook never swaps in. */
  private generation = 0;

  constructor(
    oxStore: OxStore,
    config: StoreConfig,
    prefixes: PrefixMap,
    plugins: Plugin<unknown>[],
    oxigraph: Oxigraph,
    report: ReportGraph,
  ) {
    this.report = report;
    this.oxStore = oxStore;
    this.config = config;
    this._prefixes = { ...prefixes }; // Shallow copy — consumer can't mutate
    this.plugins = plugins;
    this.oxigraph = oxigraph; // Held for validate(), which builds a separate shapes store
    this.oxNamedNode = oxigraph.namedNode; // Held for reload(), which needs to create NamedNodes
    this.pluginApis = new Map();
  }

  /** @see Store.size */
  get size(): number {
    return this.oxStore.size - this.report.size;
  }

  get prefixes(): Readonly<PrefixMap> {
    return this._prefixes;
  }

  get validation(): ValidationReport | undefined {
    return this.run;
  }

  /** @internal — the graph being served, for the contexts handed to plugins. */
  get graph(): OxStore {
    return this.oxStore;
  }

  get validationMode(): ValidationMode {
    return this.config.validation ?? "off";
  }

  /**
   * Validate the store as its validation mode says, keep the run, and
   * write it into the validation graph of the graph being served (new at
   * boot and after every reload); with validation off, keep neither.
   * A run that cannot complete (an ill-formed or recursive shape) is kept
   * as a failed run, never thrown: the store serves its data whatever the
   * validation says.
   *
   * @internal — used by createStore() and reload() once the plugins ran.
   */
  recordValidation(): void {
    // The graph is new (at boot, or swapped in by a reload): it holds no
    // report, so the run never reads one.
    this.run = undefined;
    if (this.validationMode === "off") return;
    const select = createSelectRunner(this.oxStore);
    let run: ValidationReport;
    try {
      run = validateGraph(select, select);
    } catch (error) {
      run = {
        conforms: false,
        results: [],
        profile: "shacl-1.2",
        error: (error as Error).message,
      };
    }
    this.run = mintResultIds(run);
    this.report.write(this.run);
  }

  api<T = unknown>(pluginName: string): T | undefined {
    return this.pluginApis.get(pluginName) as T | undefined;
  }

  /** @internal — used by createStore() to set plugin APIs after onReady. */
  setPluginApi(name: string, value: unknown): void {
    this.pluginApis.set(name, value);
  }

  async query<Q extends string>(
    sparqlQuery: SPARQL<Q>,
  ): Promise<InferQueryResult<Q>> {
    let queryStr = sparqlQuery as string;

    // Step 1: Prepend registered PREFIX declarations
    queryStr = expandPrefixes(queryStr, this._prefixes);

    // Step 2: Create plugin context for hooks that need it
    const ctx = createPluginContext(
      () => this.oxStore,
      this.oxNamedNode,
      this._prefixes,
      this.validationMode,
    );

    // Step 3: Run onQuery plugin hooks (in array order)
    // Plugins can rewrite the query string, e.g., to add LIMIT clauses
    for (const plugin of this.plugins) {
      if (plugin.onQuery) {
        const modified = plugin.onQuery(queryStr, ctx);
        if (typeof modified === "string") {
          queryStr = modified;
        }
      }
    }

    // Step 4: Execute via Oxigraph
    // The default graph is the union of every graph, so you don't need
    // explicit GRAPH clauses to query across graphs
    const rawResult = this.oxStore.query(queryStr, {
      use_default_graph_as_union: true,
    });

    // Step 5: Parse into discriminated union
    let result = parseRawResult(rawResult);

    // Step 6: Run onResult plugin hooks (in array order)
    // Plugins can transform results, e.g., to add computed fields
    for (const plugin of this.plugins) {
      if (plugin.onResult) {
        const modified = plugin.onResult(result, ctx);
        if (modified) {
          result = modified;
        }
      }
    }

    return result as InferQueryResult<Q>;
  }

  async reload(options?: ReloadOptions): Promise<void> {
    const force = options?.force ?? false;
    // The reload builds the new graph beside the one being served and swaps
    // it in, with its plugin APIs and its validation run, in one
    // synchronous step: until then every query reads the previous graph,
    // whole, with its report; after it, the new one, and the previous graph
    // is released (every read of a graph is synchronous, so none is under
    // way). A reload that fails, or that a newer reload overtook, releases
    // what it built and changes nothing.
    const generation = ++this.generation;
    const next = new this.oxigraph.Store();
    const building = { done: false };
    try {
      if (
        !force &&
        this.config.cache &&
        tryLoadCache(next, this.config.cache)
      ) {
        this.swap(next, new Map(), generation, false);
        return;
      }

      // The context follows the graph being built, then the store's current
      // graph once this reload is over.
      const ctx = createPluginContext(
        () => (building.done ? this.oxStore : next),
        this.oxNamedNode,
        this._prefixes,
        this.validationMode,
      );

      if (this.config.dump) {
        loadDump(next, this.config.dump);
      }

      // Re-resolve sources from disk (files may have changed)
      const sources = resolveSources(
        this.config.sources,
        this.config.cwd ?? process.cwd(),
      );

      for (const source of sources) {
        // Run onLoad plugins for each source
        for (const plugin of this.plugins) {
          if (plugin.onLoad) {
            await plugin.onLoad(source, ctx);
          }
        }

        loadSource(next, this.oxNamedNode, source);
      }

      // Run onReload plugins after all sources are loaded
      const apis = new Map<string, unknown>();
      for (const plugin of this.plugins) {
        if (plugin.onReload) {
          const api = await plugin.onReload(ctx);
          if (api !== undefined && api !== null) {
            apis.set(plugin.name, api);
          }
        }
      }

      this.swap(next, apis, generation, Boolean(this.config.cache));
    } finally {
      building.done = true;
      if (this.oxStore !== next) release(next);
    }
  }

  /**
   * Serve a newly built graph, unless a newer reload has started since it
   * began: swap it in with the plugin APIs its reload produced, validate it,
   * write the cache (without the report) and release the previous graph,
   * all synchronously, so no query runs between the previous graph and the
   * new one with its run.
   */
  private swap(
    next: OxStore,
    apis: ReadonlyMap<string, unknown>,
    generation: number,
    cache: boolean,
  ): void {
    if (generation !== this.generation) return;
    const previous = this.oxStore;
    this.oxStore = next;
    this.report = createReportGraph(next);
    for (const [name, api] of apis) {
      this.pluginApis.set(name, api);
    }
    this.recordValidation();
    if (cache) {
      this.report.without(() => writeCache(next, this.config.cache as string));
    }
    release(previous);
  }

  async validate(options: ValidateOptions = {}): Promise<ValidationReport> {
    // Shapes run their queries straight on Oxigraph: plugin query hooks and
    // registered prefixes apply to consumer queries, not to compiled shapes.
    const data = createSelectRunner(this.oxStore);
    if (!options.shapes) {
      // validateGraph is synchronous, so no query can see the report missing.
      return this.report.without(() => validateGraph(data, data, options));
    }
    const shapesStore = new this.oxigraph.Store();
    try {
      const sources = resolveSources(
        options.shapes,
        this.config.cwd ?? process.cwd(),
      );
      for (const source of sources) {
        loadSource(shapesStore, this.oxNamedNode, source);
      }
      const shapes = createSelectRunner(shapesStore);
      return this.report.without(() => validateGraph(data, shapes, options));
    } finally {
      release(shapesStore);
    }
  }

  async describeShapes(
    options?: DescribeShapesOptions,
  ): Promise<ShapesDescription> {
    return describeShapes(createSelectRunner(this.oxStore), options);
  }

  dump(): string {
    // Serializing is synchronous, so no query can see the report missing.
    return this.report.without(() =>
      this.oxStore.dump({ format: NQUADS_MIME }),
    );
  }

  dispose(): void {
    // Run onDispose hooks in reverse order (LIFO, like destructors)
    for (let i = this.plugins.length - 1; i >= 0; i--) {
      const plugin = this.plugins[i] as (typeof this.plugins)[number];
      if (plugin.onDispose) {
        try {
          plugin.onDispose();
        } catch {
          // Swallow errors during dispose — don't break the chain
        }
      }
    }
    this.pluginApis.clear();
  }
}

/**
 * Wrap an Oxigraph store as a SELECT runner over the union of its graphs,
 * returning term-preserving rows.
 */
function createSelectRunner(oxStore: OxStore): SelectRunner {
  // Compiled shapes are SELECT queries, so the result is always a SelectResult.
  return (query) =>
    (
      parseRawResult(
        oxStore.query(query, { use_default_graph_as_union: true }),
      ) as SelectResult
    ).termBindings;
}

// ---------------------------------------------------------------------------
// Source loading
// ---------------------------------------------------------------------------

/**
 * Load a single resolved source into the Oxigraph store.
 * If the source specifies a named graph, triples are loaded into that graph.
 * Otherwise they go into the default graph.
 *
 * @note Impure — mutates the Oxigraph store.
 */
function loadSource(
  oxStore: OxStore,
  oxNamedNode: (value: string) => OxNamedNode,
  source: ResolvedSource,
): void {
  const mimeType = toMimeType(source.format);

  if (source.graph) {
    oxStore.load(source.content, {
      format: mimeType,
      to_graph_name: oxNamedNode(source.graph),
    });
  } else {
    oxStore.load(source.content, { format: mimeType });
  }
}

// ---------------------------------------------------------------------------
// Dump
//
// A dump is the store's quads as N-Quads, the one format that keeps the
// named graphs. The store hands the text to its caller and takes it back at
// creation: it reads and writes no file for it.
// ---------------------------------------------------------------------------

const NQUADS_MIME = "application/n-quads";

/**
 * Load a dump into the Oxigraph store, without the parser's checks when
 * its checksum proves the text is the one that was hashed.
 *
 * @note Impure — mutates the Oxigraph store.
 * @throws When the text is not N-Quads the parser accepts.
 */
function loadDump(oxStore: OxStore, dump: StoreDump): void {
  try {
    oxStore.load(dump.nquads, {
      format: NQUADS_MIME,
      lenient: dump.sha256 === checksumOf(dump.nquads),
    });
  } catch (error) {
    throw new Error(
      `ke: the dump cannot be loaded: ${(error as Error).message}`,
      { cause: error },
    );
  }
}

// ---------------------------------------------------------------------------
// Cache
//
// The cache serializes the entire store to N-Quads format on first boot.
// On subsequent boots, the N-Quads file is loaded directly into Oxigraph,
// skipping source resolution, file reading, and TTL parsing.
//
// N-Quads is used because it preserves named graph information and is
// Oxigraph's fastest serialization format.
//
// Cache invalidation is manual: consumers call `store.reload({ force: true })`
// or delete the cache file. Automatic invalidation (e.g., mtime checking)
// may be added in a future version.
//
// The dump is written atomically, with a sha256 sidecar beside it.
// ---------------------------------------------------------------------------

const CHECKSUM_SUFFIX = ".sha256";

/**
 * Try to load the store from a serialized N-Quads cache file.
 * Returns true if the cache was loaded successfully, false otherwise.
 *
 * @note Impure — reads serialized cache from disk into the store.
 */
function tryLoadCache(oxStore: OxStore, cachePath: string): boolean {
  const absPath = resolve(cachePath);
  if (!existsSync(absPath)) return false;

  try {
    const data = readFileSync(absPath, "utf-8");
    let lenient = false;
    const checksumPath = `${absPath}${CHECKSUM_SUFFIX}`;
    if (existsSync(checksumPath)) {
      // Lenient only on bytes proven identical to writeCache's own dump.
      lenient = readFileSync(checksumPath, "utf-8").trim() === checksumOf(data);
    }
    oxStore.load(data, { format: NQUADS_MIME, lenient });
    return true;
  } catch {
    // Cache is corrupted or unreadable — fall through to normal loading.
    return false;
  }
}

/**
 * Serialize the entire store to an N-Quads cache file.
 * Creates parent directories if they don't exist.
 *
 * @note Impure — writes serialized store to disk as N-Quads.
 */
function writeCache(oxStore: OxStore, cachePath: string): void {
  const absPath = resolve(cachePath);
  const dir = dirname(absPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  const data = oxStore.dump({ format: NQUADS_MIME });
  const tempPath = `${absPath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tempPath, data, "utf-8");
    renameSync(tempPath, absPath);
  } finally {
    rmSync(tempPath, { force: true });
  }
  try {
    writeFileSync(`${absPath}${CHECKSUM_SUFFIX}`, checksumOf(data), "utf-8");
  } catch {
    // Best-effort — a failed write only means a strict next boot.
  }
}

function checksumOf(data: string): string {
  return createHash("sha256").update(data).digest("hex");
}

// ---------------------------------------------------------------------------
// Oxigraph WASM module loading
// ---------------------------------------------------------------------------

/**
 * Dynamically import the Oxigraph WASM module.
 *
 * We use dynamic import() rather than a top-level import because:
 * 1. Oxigraph is a WASM module that needs initialization
 * 2. Dynamic import allows ke to be imported without triggering WASM loading
 *    (useful for type-only imports, testing, etc.)
 * 3. The consumer controls when the WASM cost is paid (at createStore() time)
 *
 * @note Impure — loads WASM module, triggers WASM initialization.
 */
async function loadOxigraph() {
  try {
    return await import("oxigraph");
  } catch (error) {
    /* v8 ignore next 3 -- only triggers if oxigraph is not installed */
    throw new Error(
      `Failed to load oxigraph. Make sure it is installed: ${error}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Public API — the sole entry point
// ---------------------------------------------------------------------------

/**
 * Create a new ke triple store (sole entry point).
 *
 * This is the only way to create a Store. It:
 * 1. Loads the Oxigraph WASM module
 * 2. Creates a new Oxigraph Store instance
 * 3. Tries to load from cache (if configured)
 * 4. If no cache hit: resolves sources, reads files, runs onLoad plugins,
 *    parses TTL into the store
 * 5. Runs onReady plugins (can query/inject computed data)
 * 6. Writes cache (after plugins, so injected triples are cached)
 * 7. Returns a Store interface with prefix expansion and plugin hooks
 *
 * @note Impure — reads TTL files from disk, loads WASM module, writes cache.
 *
 * @example
 * ```ts
 * const store = await createStore({
 *   sources: [
 *     "./ontology.ttl",
 *     { patterns: ["./data/*.ttl"], graph: "urn:pragma:data" },
 *   ],
 *   prefixes: {
 *     ds: "https://ds.canonical.com/",
 *     cso: "http://pragma.canonical.com/codestandards#",
 *   },
 *   plugins: [statsPlugin()],
 *   cache: "./.cache/ke-store.nq",
 * });
 *
 * const result = await store.query(sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`);
 * // result.type === "select"
 * // result.bindings === [{ name: "Button" }, { name: "Card" }, ...]
 *
 * store.dispose();
 * ```
 */
export default async function createStore(config: StoreConfig): Promise<Store> {
  const oxigraph = await loadOxigraph();
  const oxStore = new oxigraph.Store();

  const cwd = config.cwd ?? process.cwd();
  const prefixes = config.prefixes ?? {};
  const plugins = config.plugins ?? [];

  // Try cache first — if it hits, we skip all source resolution and parsing
  let loadedFromCache = false;
  if (config.cache) {
    loadedFromCache = tryLoadCache(oxStore, config.cache);
  }

  // Create plugin context for lifecycle hooks
  const report = createReportGraph(oxStore);
  // The boot context follows the store's current graph, across reloads.
  let current: () => OxStore = () => oxStore;
  const ctx = createPluginContext(
    () => current(),
    oxigraph.namedNode,
    prefixes,
    config.validation ?? "off",
  );

  // No cache hit — load the dump, then resolve sources, run plugins, load
  // into Oxigraph
  if (!loadedFromCache) {
    if (config.dump) {
      loadDump(oxStore, config.dump);
    }
    const sources = resolveSources(config.sources, cwd);

    for (const source of sources) {
      // Run onLoad plugin hooks before Oxigraph parses the content
      for (const plugin of plugins) {
        if (plugin.onLoad) {
          await plugin.onLoad(source, ctx);
        }
      }

      loadSource(oxStore, oxigraph.namedNode, source);
    }
  }

  // Create the store instance
  const store = new KeStore(
    oxStore,
    config,
    prefixes,
    plugins,
    oxigraph,
    report,
  );
  current = () => store.graph;

  // Run onReady plugins — store is fully populated and queryable.
  // Skipped on cache hit only if onReady is not defined — if a plugin
  // has onReady, it always runs (it may compute derived data or APIs).
  for (const plugin of plugins) {
    if (plugin.onReady) {
      const api = await plugin.onReady(ctx);
      if (api !== undefined && api !== null) {
        store.setPluginApi(plugin.name, api);
      }
    }
  }

  // Write cache AFTER onReady plugins, so plugin-injected triples are cached
  if (!loadedFromCache && config.cache) {
    writeCache(oxStore, config.cache);
  }

  // Validate last: the run covers what the plugins added, and the cache
  // never holds a report
  store.recordValidation();

  return store;
}
