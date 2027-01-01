// =============================================================================
// @canonical/ke — Store creation and implementation
//
// This is the core of ke. The `createStore()` function is the sole entry point.
// It makes a triple store on the engine it is given, loads RDF text into it,
// validates the graph when the configuration asks for it, and returns a
// Store type.
//
// Architecture:
//   createStore(config) → [parse] → [validate] → KeStore
//
// The engine is Oxigraph, and this module names it in types only: the build
// that runs is the caller's choice, made in `@canonical/ke/node` or
// `@canonical/ke/web`. So this module, and all it imports, runs wherever
// WebAssembly does.
//
// A store is whole when createStore() returns it: nothing loads into it,
// replaces its graph or hooks into its queries afterwards. Different data is
// a different store.
//
// The KeStore class wraps the Oxigraph Store with:
//   - Automatic prefix expansion (PREFIX declarations prepended to queries)
//   - Query result parsing into discriminated union types
//   - Named graph support via use_default_graph_as_union
//   - Its validation run, kept as data and as a graph
//   - Its quads as N-Quads text, which another store loads as a source
//   - Its release, which frees the graph's memory and ends the store
// =============================================================================

import freezeDeep from "./freezeDeep.js";
import {
  createReportTriples,
  describeShapes,
  gatherReport,
  mintResultIds,
  runValidation,
  VALIDATION_GRAPH,
} from "./shacl/index.js";
import type { SelectRunner } from "./shacl/types.js";
import type {
  AskResult,
  Binding,
  ConstructResult,
  DescribeShapesOptions,
  InferQueryResult,
  PrefixMap,
  Quad,
  QueryResult,
  RdfFormat,
  SelectResult,
  ShapesDescription,
  Source,
  SPARQL,
  Store,
  StoreConfig,
  StoreMembers,
  StoreValidation,
  Term,
  TermBinding,
  Triple,
  ValidateOptions,
  ValidationReport,
} from "./types.js";

// ---------------------------------------------------------------------------
// Oxigraph type aliases
//
// Types only: nothing here loads Oxigraph. Its builds share these types, so
// the ones of the build for Node stand for both.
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

const FORMAT_MIME: Record<RdfFormat, string> = {
  turtle: "text/turtle",
  ntriples: "application/n-triples",
  nquads: "application/n-quads",
  rdfxml: "application/rdf+xml",
};

/** Resolve a format key to its MIME type. */
function toMimeType(format: RdfFormat): string {
  return FORMAT_MIME[format];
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
// parseRawResult() serves both KeStore.query() and the SELECT runner the
// validator reads the store through.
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
 * when stores are made back to back.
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
    // Every Oxigraph literal has a datatype, read as a new term.
    const datatypeTerm = (term as { datatype: OxNamedNode }).datatype;
    const datatype = datatypeTerm.value;
    freeTerm(datatypeTerm);
    const language = (term as { language?: string }).language;
    const direction = (term as { direction?: "ltr" | "rtl" }).direction;
    return {
      termType: "Literal",
      value: term.value,
      // xsd:string, rdf:langString and rdf:dirLangString are implied by the
      // language/direction tags — omit them to keep the term canonical.
      ...(datatype &&
      datatype !== XSD_STRING &&
      datatype !== RDF_LANG_STRING &&
      datatype !== RDF_DIR_LANG_STRING
        ? { datatype }
        : {}),
      ...(language ? { language } : {}),
      ...(direction ? { direction } : {}),
    };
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
// No validation run ever sees the report. The recorded run, at creation,
// validates a graph that holds no report yet. A run by hand,
// store.validate(), takes the report's quads out and puts the same quads
// back around the reads and the queries of the validation, which are
// synchronous: no other code, and so no query, runs between the two, so
// nothing can observe the missing report. The report of the run is
// gathered from the rows once the quads are back: the identities of its
// shapes are digests, which are awaited, and nothing is awaited while the
// report is out. Serializing leaves the report out the same way. The engine only
// ever removes triples it wrote in the validation graph, and a source may
// not load into it.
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
 * Release a graph's memory at once. Left alone, Oxigraph frees a store's
 * WebAssembly memory only when the store has been collected and a finalizer
 * runs, which waits for a turn of the event loop and for a collection that
 * some versions of Node never make.
 *
 * @note Impure — frees the store; it must not be read again.
 */
function release(graph: OxStore): void {
  (graph as unknown as { free(): void }).free();
}

/** Create the error for a member that reads the graph of a released store. */
function createReleasedError(member: string): Error {
  return new Error(
    `ke: cannot read ${member} of a released store: store[Symbol.dispose]() or the end of its \`using\` block freed its graph. Make a new store with createStore(), and release a store only when nothing reads it any more`,
  );
}

/**
 * Create the error for a source that would write into the validation graph,
 * which belongs to the engine.
 */
function createValidationGraphError({ label = "inline" }: Source): Error {
  return new Error(
    `ke: the source ${label} cannot load into ${VALIDATION_GRAPH}: that graph holds the store's validation report`,
  );
}

// ---------------------------------------------------------------------------
// KeStore — the internal Store implementation
// ---------------------------------------------------------------------------

/**
 * Internal Store implementation wrapping an Oxigraph WASM store.
 *
 * This class is not exported — consumers interact with the Store type.
 * createStore() is the only way to create an instance.
 */
class KeStore<V extends StoreValidation> implements StoreMembers {
  readonly prefixes: Readonly<PrefixMap>;
  readonly validation: V["validation"];
  readonly validationMode: V["validationMode"];
  // Private in the language, not only in the types: what holds the store
  // cannot be reached from outside it, so nothing outside can change it.
  // The graph is the one part that ends: releasing the store frees it and
  // leaves undefined here, and members read it through #graph() alone, so
  // none can hand Oxigraph a graph it has freed. Freezing the store does not
  // reach a private field.
  #oxStore: OxStore | undefined;
  readonly #oxigraph: Oxigraph;
  readonly #report: ReportGraph;

  constructor(
    parts: {
      oxStore: OxStore;
      oxigraph: Oxigraph;
      report: ReportGraph;
      prefixes: Readonly<PrefixMap>;
    },
    validation: V,
  ) {
    this.#oxStore = parts.oxStore;
    this.#oxigraph = parts.oxigraph; // Held for validate(), which builds a separate shapes store
    this.#report = parts.report;
    this.prefixes = parts.prefixes;
    this.validationMode = validation.validationMode;
    this.validation = validation.validation;
    // `readonly` is erased when the code runs: freezing is what makes a
    // write to a member of the store throw.
    Object.freeze(this);
  }

  /**
   * The store's graph, for the member that reads it.
   *
   * @throws When the store was released.
   */
  #graph(member: string): OxStore {
    if (!this.#oxStore) throw createReleasedError(member);
    return this.#oxStore;
  }

  /** @see Store.size */
  get size(): number {
    return this.#graph("size").size - this.#report.size;
  }

  async query<Q extends string>(
    sparqlQuery: SPARQL<Q>,
  ): Promise<InferQueryResult<Q>> {
    const graph = this.#graph("query()");

    // Prepend the registered PREFIX declarations.
    const queryStr = expandPrefixes(sparqlQuery as string, this.prefixes);

    // The default graph is the union of every graph, so you don't need
    // explicit GRAPH clauses to query across graphs.
    const rawResult = graph.query(queryStr, {
      use_default_graph_as_union: true,
    });

    return parseRawResult(rawResult) as InferQueryResult<Q>;
  }

  async validate(options: ValidateOptions = {}): Promise<ValidationReport> {
    // Shapes run their queries straight on Oxigraph: registered prefixes
    // apply to consumer queries, not to compiled shapes.
    const data = createSelectRunner(this.#graph("validate()"));
    if (!options.shapes) {
      // runValidation is synchronous, so no query can see the report missing.
      return gatherReport(
        this.#report.without(() => runValidation(data, data, options)),
      );
    }
    const shapesStore = new this.#oxigraph.Store();
    try {
      loadSources(shapesStore, this.#oxigraph, options.shapes);
      const shapes = createSelectRunner(shapesStore);
      // The run holds everything it read of the shapes, so their store is
      // released while the report is gathered.
      return gatherReport(
        this.#report.without(() => runValidation(data, shapes, options)),
      );
    } finally {
      release(shapesStore);
    }
  }

  async describeShapes(
    options?: DescribeShapesOptions,
  ): Promise<ShapesDescription> {
    return describeShapes(
      createSelectRunner(this.#graph("describeShapes()")),
      options,
    );
  }

  serialize(): string {
    const graph = this.#graph("serialize()");
    // Serializing is synchronous, so no query can see the report missing.
    return this.#report.without(() =>
      graph.dump({ format: toMimeType("nquads") }),
    );
  }

  [Symbol.dispose](): void {
    // Every member reads the graph synchronously, so none is part-way
    // through it here.
    if (!this.#oxStore) return;
    release(this.#oxStore);
    this.#oxStore = undefined;
  }
}

/**
 * Validate a loaded graph against its own shapes, write the run into the
 * validation graph, and return it frozen. A run that cannot complete (an
 * ill-formed or recursive shape, or a platform without `crypto.subtle` to
 * compute an identity with) is recorded as a failed run, never thrown: the
 * store serves its data whatever the validation says.
 *
 * It runs once, when everything is loaded: the graph holds no report yet,
 * so the run never reads one.
 *
 * @note Impure — writes the validation graph, the one place a query reads
 * the run as RDF.
 */
async function recordValidation(
  oxStore: OxStore,
  report: ReportGraph,
): Promise<ValidationReport> {
  const select = createSelectRunner(oxStore);
  let run: ValidationReport;
  try {
    run = await mintResultIds(
      await gatherReport(runValidation(select, select)),
    );
  } catch (error) {
    run = {
      conforms: false,
      results: [],
      profile: "shacl-1.2",
      error: (error as Error).message,
    };
  }
  const recorded = freezeDeep(run);
  report.write(recorded);
  return recorded;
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
 * Load a single source into the Oxigraph store.
 * If the source specifies a named graph, triples are loaded into that graph.
 * Otherwise they go into the default graph. An N-Quads statement that names
 * its graph goes there whatever the source specifies.
 *
 * It runs before the store's report is written, and on the store a run by
 * hand loads its shapes into: any quad the validation graph holds afterwards
 * came from the source.
 *
 * @note Impure — mutates the Oxigraph store.
 * @throws When the content cannot be parsed, or is N-Quads that names the
 * validation graph.
 */
function loadSource(
  oxStore: OxStore,
  oxNamedNode: (value: string) => OxNamedNode,
  source: Source,
): void {
  const { format = "turtle" } = source;
  // The name of the graph is an Oxigraph object apart from the store, which
  // releasing the store does not free.
  const graphName = source.graph ? oxNamedNode(source.graph) : undefined;
  try {
    oxStore.load(source.content, {
      format: toMimeType(format),
      ...(graphName ? { to_graph_name: graphName } : {}),
      ...(source.trusted ? { lenient: true } : {}),
    });
  } finally {
    if (graphName) freeTerm(graphName);
  }
  if (
    format === "nquads" &&
    oxStore.query(`ASK { GRAPH <${VALIDATION_GRAPH}> { ?s ?p ?o } }`)
  ) {
    throw createValidationGraphError(source);
  }
}

/**
 * Load sources into the Oxigraph store, in order. A source whose `graph` is
 * the validation graph is refused before any is loaded.
 *
 * @note Impure — mutates the Oxigraph store.
 * @throws When a source cannot be parsed, or would write into the validation
 * graph.
 */
function loadSources(
  oxStore: OxStore,
  oxigraph: Oxigraph,
  sources: Source[],
): void {
  for (const source of sources) {
    if (source.graph === VALIDATION_GRAPH) {
      throw createValidationGraphError(source);
    }
  }
  for (const source of sources) {
    loadSource(oxStore, oxigraph.namedNode, source);
  }
}

// ---------------------------------------------------------------------------
// Public API — the sole entry point
// ---------------------------------------------------------------------------

/**
 * Create a new ke triple store (sole entry point).
 *
 * This is the only way to create a Store. It:
 * 1. Creates a new Oxigraph store on the engine it is given
 * 2. Parses the sources into it
 * 3. Validates the graph, if the configuration asks for it
 * 4. Returns a Store with prefix expansion
 *
 * The store it returns is whole: it holds what the sources held, and
 * nothing changes it afterwards. `store[Symbol.dispose]()`, or a `using`
 * declaration, frees its memory when the caller is done with it.
 *
 * It reads no file and loads no engine. On Node, `readSources()` and
 * `loadEngine()` of `@canonical/ke/node` do; in a browser or a worker,
 * `startEngine()` of `@canonical/ke/web` gives the engine.
 *
 * @note Impure — allocates memory of the engine, and, to name what a
 * validation found, computes digests with `crypto.subtle`.
 * @throws When a source cannot be parsed or names the validation graph.
 *
 * @example
 * ```ts
 * import { createStore, sparql } from "@canonical/ke";
 * import { loadEngine, readSources } from "@canonical/ke/node";
 *
 * const store = await createStore({
 *   engine: await loadEngine(),
 *   sources: readSources({
 *     patterns: ["ontology.ttl", "data/*.ttl"],
 *     cwd: import.meta.dirname,
 *   }),
 *   prefixes: { ds: "https://ds.canonical.com/" },
 * });
 *
 * const result = await store.query(sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`);
 * // result.type === "select"
 * // result.bindings === [{ name: "Button" }, { name: "Card" }, ...]
 * ```
 */
export default async function createStore(config: StoreConfig): Promise<Store> {
  // Everything the store reads of its configuration is read here, before
  // anything is awaited: a caller that changes the object afterwards changes
  // nothing of the store.
  const validationMode = config.validation ?? "off";
  const prefixes = Object.freeze({ ...config.prefixes });
  // An engine is the Oxigraph module itself (see loadEngine and startEngine).
  const oxigraph = config.engine as unknown as Oxigraph;
  const oxStore = new oxigraph.Store();
  try {
    loadSources(oxStore, oxigraph, config.sources);
  } catch (error) {
    // No store is returned to release this graph, so it is released here.
    try {
      release(oxStore);
      /* v8 ignore next 4 -- only triggers when the engine itself has failed */
    } catch {
      // An engine that ran out of memory cannot free either: the error to
      // report is the one that refused the source.
    }
    throw error;
  }

  const report = createReportGraph(oxStore);
  const parts = { oxStore, oxigraph, report, prefixes };
  if (validationMode === "off") {
    return new KeStore(parts, { validationMode, validation: undefined });
  }
  return new KeStore(parts, {
    validationMode,
    validation: await recordValidation(oxStore, report),
  });
}
