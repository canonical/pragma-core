import type { Plugin, PrefixMap, Store } from "../lib/types.js";

/**
 * A named graph source: TTL content assigned to a specific graph URI.
 */
export interface GraphSource {
  /** TTL content to load into this graph. */
  ttl: string;
  /** Named graph URI. */
  graph: string;
}

/**
 * Options for creating a test store.
 */
export interface TestStoreOptions {
  /**
   * TTL content to load into the default graph.
   * Defaults to PEOPLE_TTL. Pass a string or array of strings.
   * These go into the default graph (no named graph assignment).
   */
  ttl?: string | string[];

  /**
   * Named graph sources. Each entry's TTL is loaded into the specified graph.
   * Use alongside `ttl` to test mixed default + named graph scenarios.
   */
  graphs?: GraphSource[];

  /** Plugins to register. */
  plugins?: Plugin<unknown>[];

  /** Prefix map to register. */
  prefixes?: PrefixMap;

  /** Whether to enable caching. */
  cache?: boolean;
}

/**
 * Result from createTestStore, includes cleanup function.
 */
export interface TestStoreResult {
  store: Store;
  tmpDir: string;
  cleanup: () => void;
}

/** One validation case of a W3C SHACL test suite. */
export interface ShaclSuiteCase {
  /** The entry IRI relative to the suite root, e.g. `core/node/and-001`. */
  id: string;
  /** The entry IRI. */
  entry: string;
  /** The manifest file that lists the entry. */
  manifest: string;
  /** The data graph file. */
  data: string;
  /** The shapes graph file. */
  shapes: string;
  /** True when the expected outcome is a failure rather than a report. */
  failure: boolean;
  /** The conformance-disallow set the expected report declares (empty: the default). */
  disallows: string[];
}

/** The outcome of one suite case: the canonical expected and actual reports. */
export interface ShaclCaseOutcome {
  expected: string[];
  actual: string[];
}
