// =============================================================================
// The precompute artifact (Prisma-DMMF pattern): RawExtraction is the only
// store-dependent pass output and is fully serializable. Build once with the
// store; rebuild the executable schema anywhere in milliseconds — no Oxigraph,
// no TTL parse, no SPARQL.
//
// The artifact also holds the options that shape the schema (SchemaOptions),
// so a boot rebuilds the schema that was built without being told how.
// `extensions` hold functions and are never written: every boot passes them.
//
// `sourcesHash` is how a caller tells a stale artifact: it fingerprints the
// TTL inputs (FNV-1a 64 — staleness detection, not security). Nothing here
// compares it. The caller checks it against `hashSources` of the sources it
// loads and runs a live compile on a mismatch.
// =============================================================================

import type { RawExtraction } from "../shared/index.js";
import { ARTIFACT_VERSION } from "./constants.js";
import type { SchemaOptions, SerializedExtraction } from "./types.js";

/** FNV-1a 64-bit hash of a string. Deterministic, dependency-free, platform-free. */
const hashFnv1a64 = (input: string, seed = 0xcbf29ce484222325n): bigint => {
  const PRIME = 0x100000001b3n;
  const MASK = 0xffffffffffffffffn;
  let hash = seed;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * PRIME) & MASK;
  }
  return hash;
};

/**
 * Fingerprint a set of source contents as a 16-character hex string
 * (FNV-1a 64 — staleness detection, not security). Order-independent
 * (sources are combined commutatively) so glob ordering differences don't
 * churn the hash.
 */
export const hashSources = (contents: Iterable<string>): string => {
  let combined = 0n;
  for (const content of contents) {
    combined ^= hashFnv1a64(content);
  }
  return combined.toString(16).padStart(16, "0");
};

/**
 * Serialize a RawExtraction (plus the fingerprint of the sources it was
 * built from) to the JSON artifact format — the input for artifact boots
 * via compileFromExtraction.
 *
 * `options` are the ones `compile` was given: pass the same object to both,
 * and `{}` for a compile without options. The fields of SchemaOptions are
 * written as given, a default is not filled in, and a run-time option in the
 * same object is left out.
 */
export const serializeExtraction = (
  extraction: RawExtraction,
  sourcesHash: string,
  options: SchemaOptions,
): string =>
  JSON.stringify(
    {
      version: ARTIFACT_VERSION,
      sourcesHash,
      options: {
        mappings: options.mappings,
        relay: options.relay,
        incremental: options.incremental,
        nonNullOverrides: options.nonNullOverrides,
        mode: options.mode,
        prefixing: options.prefixing,
        validationReport: options.validationReport,
        provider: options.provider,
        revision: options.revision,
        standardVocabFields: options.standardVocabFields,
      } satisfies Record<keyof SchemaOptions, unknown>,
      classes: extraction.classes,
      properties: extraction.properties,
      inverses: extraction.inverses,
      functionals: [...extraction.functionals],
      datatypes: extraction.datatypes,
      namespaces: [...extraction.namespaces],
      deferredSyntheticNamespaces: extraction.deferredSyntheticNamespaces ?? [],
      shaclConstraints: extraction.shaclConstraints,
      shapeGroups: extraction.shapeGroups,
      unions: extraction.unions,
      instanceStats: [...extraction.instanceStats],
      selfReferential: [...extraction.selfReferential],
      functionalViolations: [...extraction.functionalViolations],
      undeclaredPredicates: [...extraction.undeclaredPredicates],
      annotations: [...extraction.annotations].map(([target, values]) => [
        target,
        [...values],
      ]),
      deepBlankNesting: extraction.deepBlankNesting,
      graphqlAnnotations: extraction.graphqlAnnotations,
    } satisfies SerializedExtraction,
    null,
    0,
  );

/**
 * Parse a serialized extraction artifact (JSON text or already-parsed
 * object) back into a RawExtraction, its sources fingerprint and the options
 * that shape its schema. Throws when the artifact's format version is not the
 * supported one.
 */
export const deserializeExtraction = (
  artifact: string | SerializedExtraction,
): {
  extraction: RawExtraction;
  sourcesHash: string;
  options: SchemaOptions;
} => {
  const parsed: SerializedExtraction =
    typeof artifact === "string" ? JSON.parse(artifact) : artifact;
  if (parsed.version !== ARTIFACT_VERSION) {
    throw new Error(
      `ke-graphql: extraction artifact version ${parsed.version} is not supported (expected ${ARTIFACT_VERSION}) — regenerate it`,
    );
  }
  return {
    sourcesHash: parsed.sourcesHash,
    options: parsed.options,
    extraction: {
      classes: parsed.classes,
      properties: parsed.properties,
      inverses: parsed.inverses,
      functionals: new Set(parsed.functionals),
      datatypes: parsed.datatypes,
      namespaces: new Map(parsed.namespaces),
      // Artifacts serialized before the deferral existed lack the field, and
      // [] is exactly the state they were built under — Pass 2 then raises
      // nothing, which is what those artifacts already do today.
      deferredSyntheticNamespaces: parsed.deferredSyntheticNamespaces ?? [],
      shaclConstraints: parsed.shaclConstraints,
      shapeGroups: parsed.shapeGroups,
      unions: parsed.unions,
      instanceStats: new Map(parsed.instanceStats),
      selfReferential: new Set(parsed.selfReferential),
      functionalViolations: new Set(parsed.functionalViolations),
      undeclaredPredicates: new Set(parsed.undeclaredPredicates),
      annotations: new Map(
        parsed.annotations.map(([target, values]) => [target, new Map(values)]),
      ),
      deepBlankNesting: parsed.deepBlankNesting,
      // Pre-vocabulary artifacts lack the field; [] keeps them booting
      // (see the SerializedExtraction docstring; such artifacts are read under
      // the current version label, their absent fields defaulting to empty).
      graphqlAnnotations: parsed.graphqlAnnotations ?? [],
    },
  };
};
