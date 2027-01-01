// =============================================================================
// @canonical/ke-graphql — Compiler API type contracts
//
// The options and result shapes of the seven-pass pipeline's public entry
// points (compile, compileFromExtraction, the artifact codec). The IR/value/
// context contracts these build on live in the shared leaf (../shared) and are
// re-exported from the compiler barrel for the package's public surface.
// =============================================================================

import type { Store } from "@canonical/ke";
import type { GraphQLFieldConfig, GraphQLSchema } from "graphql";
import type {
  CompilerContext,
  Diagnostic,
  InstanceStats,
  MappedIR,
  NameMap,
  RawExtraction,
  RuntimeWarningHandler,
} from "../shared/index.js";
import type { ARTIFACT_VERSION } from "./constants.js";

/**
 * What a compile reads from a store: its query surface, the description of
 * its SHACL shapes, and its prefixes. A ke Store satisfies it.
 */
export type CompileSource = Pick<
  Store,
  "query" | "describeShapes" | "prefixes"
>;

/**
 * The JSON shape of a serialized extraction artifact: RawExtraction with its
 * Maps and Sets flattened to arrays, plus the artifact format version, the
 * fingerprint of the TTL sources it was built from, the options that shape
 * its schema, and what its extensions defined.
 */
export interface SerializedExtraction {
  version: typeof ARTIFACT_VERSION;
  /** Combined fingerprint of the TTL sources the extraction was built from. */
  sourcesHash: string;
  /**
   * The options that shape the schema, every one with the value the compile
   * used: the one it was given, or the default of the library that built the
   * artifact. A boot applies no default, so an artifact that leaves one out
   * is refused. Replace a value on a parsed artifact to boot another schema
   * than the one that was built.
   */
  options: Required<SchemaOptions>;
  /**
   * What the compile's `extensions` defined, as
   * `CompilerResult.extensionDefinitions` states it: `{}` for a compile
   * without extensions. Extensions hold functions and are not stored: a boot
   * passes them again, and is refused when they do not define these fields
   * and types with these texts. What an SDL does not say, such as a
   * resolver, is not compared.
   */
  extensionDefinitions: Record<string, string>;
  classes: RawExtraction["classes"];
  properties: RawExtraction["properties"];
  inverses: RawExtraction["inverses"];
  functionals: string[];
  datatypes: RawExtraction["datatypes"];
  namespaces: Array<[string, string]>;
  shaclConstraints: RawExtraction["shaclConstraints"];
  shapeGroups: RawExtraction["shapeGroups"];
  unions: RawExtraction["unions"];
  instanceStats: Array<[string, InstanceStats]>;
  selfReferential: string[];
  functionalViolations: string[];
  undeclaredPredicates: string[];
  annotations: Array<[string, Array<[string, string]>]>;
  deepBlankNesting: boolean;
  /**
   * The `graphql:` vocabulary assertions (already plain sorted tuples).
   * Optional: an extraction assembled by hand rather than by
   * `serializeExtraction` may leave it out, and it then reads as []. An
   * artifact older than its sources is the caller's to catch, by comparing
   * `sourcesHash` with `hashSources` of what it loads.
   */
  graphqlAnnotations?: RawExtraction["graphqlAnnotations"];
  /**
   * Namespaces whose synthetic-prefix warning Pass 1 deferred to Pass 2 (see
   * `RawExtraction.deferredSyntheticNamespaces`). Optional like the field
   * above: left out, it reads as [], and Pass 2 raises no deferred warning.
   */
  deferredSyntheticNamespaces?: RawExtraction["deferredSyntheticNamespaces"];
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Per-URI override of the generated mapping (rename, cardinality, shape).
 *
 * @deprecated The `graphql:` vocabulary is the primary transport for these
 * knobs: declare `graphql:name` / `graphql:singular` / `graphql:abstract` /
 * `graphql:embeddable` on the ontology term itself so every consumer
 * resolves identically. Config keys keep working and WIN per key over an
 * annotation (A005 names the shadowing) — the draft-locally workflow — but
 * upstream the value and delete the key when it stabilizes. The synthetic
 * `inverse: { graphqlName }` form stays config-only (a synthesized field
 * has no IRI to annotate); the declared-pair form is `graphql:inverse`.
 */
export interface CustomMapping {
  graphqlName?: string;
  singular?: boolean;
  abstract?: boolean;
  embeddable?: boolean;
  /** Synthesize an inverse field on the property's range type. */
  inverse?: { graphqlName: string };
}

/**
 * Custom mappings keyed by full IRI or prefixed name (e.g. "ds:tier").
 *
 * @deprecated See CustomMapping — the `graphql:` vocabulary carries these
 * knobs in the ontology; config survives as the workspace-local shadow.
 */
export type CustomMappings = Record<string, CustomMapping>;

/**
 * Per GraphQL type name: the field names promoted to non-null.
 *
 * @deprecated Declare `graphql:nonNull true` on the ontology property
 * instead. Both sources only ever promote, so the effective value is the
 * disjunction (no contradiction is expressible) and the config list keeps
 * working until removed. The lists are read and never written, so one that
 * cannot be written to, as on `CompilerResult.schemaOptions`, is taken too.
 */
export type NonNullOverrides = Record<string, readonly string[]>;

/**
 * How much of the ontology is projected into object types.
 *
 * - `"auto"` — pure heuristics: the `graphql:` annotation overlay is not
 *   consulted at all (A006 notes any assertions being ignored). This is the
 *   escape hatch: an ontology with BROKEN annotations still compiles here,
 *   because the resolver that would refuse them never runs. Byte-identical
 *   to `annotated` for an unannotated ontology.
 * - `"annotated"` (default) — the heuristic baseline with the resolved
 *   overlay applied per term. Annotations change HOW the ontology projects,
 *   never WHETHER: every class still yields a type or interface.
 * - `"explicit"` — an allowlist: only classes annotated `graphql:expose
 *   true` are projected (concrete → type, abstract → interface, embeddables
 *   gated identically); everything else is skipped like a dropped class —
 *   no type, no root fields. A007 aggregates the dropped set once; a field
 *   on an exposed class whose range class is unexposed is omitted with A008
 *   (never String-fallbacked — that would leak entity IRIs as raw strings).
 *   The TBox stays complete for browsing, but an unexposed class's
 *   `instances`/`instanceCount` answer empty/0: the population a connection
 *   paginates is definitionally typeable into the emitted schema.
 *
 * The value is also stamped into the SDL provenance header. The three mode
 * names are fixed by the schema contract (graphql-schema-spec 1), so
 * `mode:` header lines are comparable across providers.
 */
export type ProjectionMode =
  /** Pure heuristics; annotations ignored. */
  | "auto"
  /** Heuristic baseline; annotations override per term (the default). */
  | "annotated"
  /** Allowlist: only annotated elements are exposed. */
  | "explicit";

/**
 * Field-name prefixing policy. Unlike `mode`, this has real behaviour today.
 *
 * - `"none"` (default) — field names are the mapped OWL local names.
 * - `"all"` — EVERY generated field name is namespace-prefixed
 *   (`ex:uri` → `exUri`). An explicit `mappings[…].graphqlName` is never
 *   prefixed. This is the blanket remedy for an M001/M005 collision: it
 *   resolves the whole schema at once instead of one mapping per clash.
 */
export type FieldPrefixing = "none" | "all";

/** Consumer-supplied extension fields, keyed by GraphQL type name. */
export interface SchemaExtensions {
  [typeName: string]: Record<
    string,
    // biome-ignore lint/suspicious/noExplicitAny: graphql-js field configs are consumer-typed
    GraphQLFieldConfig<any, CompilerContext>
  >;
}

/**
 * Extensions may need the compiler-generated types (e.g. an `anatomy` field
 * typed as the generated Specification). The factory form receives a lookup
 * for generated types and interfaces by name.
 */
export type SchemaExtensionsInput =
  | SchemaExtensions
  | ((types: {
      type(name: string): import("graphql").GraphQLObjectType | undefined;
      iface(name: string): import("graphql").GraphQLInterfaceType | undefined;
    }) => SchemaExtensions);

/**
 * The options that shape the schema or its printed SDL. They are plain data:
 * an extraction artifact holds every one, a default included, and
 * `compileFromExtraction` reads them from there.
 */
export interface SchemaOptions {
  /**
   * @deprecated Prefer the `graphql:` annotations on the ontology terms
   * (see CustomMapping). Kept working; a key shadowing an annotation with
   * a different value wins with an A005 warning.
   */
  mappings?: CustomMappings;
  /**
   * Wire the Relay conventions: Node membership, the injected uri + _meta
   * structural fields, connections, and the root node/lookup/listing query
   * fields. Default: true.
   */
  relay?: boolean;
  /** Add @defer/@stream directives to the schema. Default: false. */
  incremental?: boolean;
  /**
   * @deprecated Prefer `graphql:nonNull` on the ontology property (see
   * NonNullOverrides). Kept working; OR-merged with the annotations.
   */
  nonNullOverrides?: NonNullOverrides;
  /**
   * Projection mode — see ProjectionMode for the three behaviors.
   * Default: DEFAULT_MODE ("annotated").
   */
  mode?: ProjectionMode;
  /**
   * Field-name prefixing policy. Default: DEFAULT_PREFIXING ("none").
   * See FieldPrefixing.
   */
  prefixing?: FieldPrefixing;
  /**
   * Serve the store's validation report: `Query.validation`,
   * `EntityMeta.violations` and their types. Default: true — a store only
   * has a report when it was created to validate itself, and mode
   * "explicit" filters it to what the schema exposes. Set false for a
   * schema that must not show validation (a public deployment of a store
   * that validates itself for its operators): the types are then absent.
   */
  validationReport?: boolean;
  /** Provider identity stamped into the SDL provenance header. */
  provider?: string;
  /** Source revision stamped into the SDL provenance header. */
  revision?: string;
  /**
   * Opt-in instance-level standard-vocabulary fields.
   * Per GraphQL type name: predicate URI → field name.
   *
   * @deprecated Superseded by the `graphql:titleFrom`/`labelFrom`/
   * `commentFrom`/`definitionFrom` annotations, which have landed — declare
   * the source predicate on the ontology term instead of naming it per
   * schema type here, and every consumer of that ontology resolves it
   * identically. Kept working, and collision-correct, for the migration.
   */
  standardVocabFields?: Record<string, Record<string, string>>;
}

/**
 * The options of a running schema: functions, and settings that change no
 * type and no field.
 */
export interface RuntimeOptions {
  /**
   * Fields the consumer adds to the generated types. They do shape the
   * schema, but they hold resolvers and graphql type objects, which are not
   * data: an extraction artifact holds only what they define, as SDL prints
   * it, and they are passed again at every boot. `compileFromExtraction`
   * refuses a boot whose extensions define another field or type than the
   * artifact holds, or define one differently. What an SDL does not say is
   * not compared: the resolver of a field and the other functions of a type,
   * and the value behind the name of an enum member.
   */
  extensions?: SchemaExtensionsInput;
  /** Resolver-time warnings (coercion failures). Default: console.warn, deduplicated. */
  onRuntimeWarning?: RuntimeWarningHandler;
  /**
   * DataLoader cache scope. "request" (default): fresh caches per
   * createContext call. "process": LRU caches shared across contexts for the
   * lifetime of this CompilerResult — sound because a store does not change
   * once it is made, and each store has caches of its own. A context made
   * over a Promise of a store takes no part: its caches are its own, as under
   * "request". Pass createContext the store itself, once made, to share them.
   * Bounded (see processCacheSize) so enumeration can't grow them without
   * limit; failed batches are evicted, never memoized.
   */
  loaderCache?: "request" | "process";
  /**
   * Maximum entries per process-lifetime loader cache (LRU), used only when
   * loaderCache is "process". Default: DEFAULT_PROCESS_CACHE_SIZE.
   */
  processCacheSize?: number;
}

/**
 * A value of plain data that cannot be written to at any depth: what
 * `CompilerResult.schemaOptions` is.
 */
export type DeepReadonly<Value> = Value extends object
  ? { readonly [Key in keyof Value]: DeepReadonly<Value[Key]> }
  : Value;

/** Options accepted by `compile`: those that shape the schema and those of its run. */
export type CompileOptions = SchemaOptions & RuntimeOptions;

/** Everything a successful compilation produces: schema, SDL, IR, context factory. */
export interface CompilerResult {
  schema: GraphQLSchema;
  diagnostics: Diagnostic[];
  nameMap: NameMap;
  /** Empty when compiled from an artifact with assumeValid (printSchema skipped). */
  sdl: string;
  mapped: MappedIR;
  /** The Pass 1 output — serializable via serializeExtraction (artifact boots). */
  extraction: RawExtraction;
  /**
   * The options that shaped the schema, every one with the value that was
   * used: the one given, or its default. serializeExtraction writes them and
   * `extensionDefinitions` into the artifact. A frozen copy: it shares
   * nothing with the options `compile` was given, and a write to any part of
   * it is refused by the compiler and throws.
   */
  readonly schemaOptions: DeepReadonly<Required<SchemaOptions>>;
  /**
   * What `extensions` defined, by schema coordinate: under `Type.field`,
   * each field they added to a type of the schema, and under `Type`, each
   * type they brought, which is one that a field of theirs refers to,
   * directly or through another such type, and that the schema does not have
   * without them. The fields come first, type after type by name and those
   * of one type in the order the schema has them, then the types by name.
   * `{}` without extensions.
   *
   * Each definition is the text SDL prints for it: for a field, its
   * description, arguments with their defaults, type and deprecation; for a
   * type, its whole definition. It is everything of an extension that an SDL
   * says. The resolver of a field and the other functions of a type are not
   * in it, nor is the value behind the name of an enum member. Frozen.
   */
  readonly extensionDefinitions: Readonly<Record<string, string>>;
  /**
   * Fresh DataLoaders per call ("request" mode) or shared caches
   * ("process" mode, over a store that is not a Promise). Accepts a Promise
   * for lazy-store boots: TBox queries answer before the store resolves,
   * but for a class's `label`, `_meta` and `instances`; those and the ABox
   * loaders await it.
   */
  createContext(store: Store | Promise<Store>): CompilerContext;
  /** Drop the shared caches ("process" mode); no-op otherwise. */
  clearLoaderCache(): void;
}

/**
 * Creates a fresh CompilerContext per call and exposes cache control for the
 * "process" loader-cache mode.
 */
export interface ContextFactory {
  (store: Store | Promise<Store>): CompilerContext;
  /** Drop the shared caches ("process" mode); no-op otherwise. */
  clearCache(): void;
}
