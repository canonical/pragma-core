// =============================================================================
// The precompute artifact (Prisma-DMMF pattern): RawExtraction is the only
// store-dependent pass output and is fully serializable. Build once with the
// store; rebuild the executable schema anywhere in milliseconds — no Oxigraph,
// no TTL parse, no SPARQL.
//
// The artifact also holds the options that shape the schema (SchemaOptions),
// each with the value the compile used, so a boot rebuilds the schema that
// was built without being told how and without applying a default.
// `extensions` hold functions and are never written: the artifact holds what
// they defined, as SDL prints it, and every boot passes them again.
//
// `sourcesHash` is how a caller tells a stale artifact: it fingerprints the
// TTL inputs (FNV-1a 64 — staleness detection, not security). Nothing here
// compares it. The caller checks it against `hashSources` of the sources it
// loads and runs a live compile on a mismatch.
// =============================================================================

import type { RawExtraction } from "../shared/index.js";
import { ARTIFACT_VERSION } from "./constants.js";
import type {
  CompilerResult,
  CustomMapping,
  SchemaOptions,
  SerializedExtraction,
} from "./types.js";

/** A value read from an artifact that is not what it must be. */
interface Mismatch {
  /** Where the value is, from the artifact down. */
  path: string;
  value: unknown;
  /** What is expected there, in words. */
  expected: string;
}

/**
 * What a value read from an artifact must be: gives the first value that is
 * not, the value itself or one inside it, and nothing when all of it is.
 */
type Kind = (value: unknown, path: string) => Mismatch | undefined;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A value that `holds` accepts as a whole. */
const a =
  (expected: string, holds: (value: unknown) => boolean): Kind =>
  (value, path) =>
    holds(value) ? undefined : { path, value, expected };

const A_BOOLEAN = a("true or false", (value) => typeof value === "boolean");

const A_STRING = a("a string", (value) => typeof value === "string");

const oneOf = (...members: string[]): Kind =>
  a(`one of ${members.map((member) => `"${member}"`).join(", ")}`, (value) =>
    members.includes(value as string),
  );

/** The first mismatch among entries, each with the path of its own. */
const findMismatch = (
  entries: [path: string, value: unknown, kind: Kind][],
): Mismatch | undefined => {
  for (const [path, value, kind] of entries) {
    const mismatch = kind(value, path);
    if (mismatch) {
      return mismatch;
    }
  }
  return undefined;
};

/** An object under any keys, whose every value is of one kind. */
const recordOf =
  (kind: Kind): Kind =>
  (value, path) =>
    isObject(value)
      ? findMismatch(
          Object.entries(value).map(([key, inner]) => [
            `${path}[${JSON.stringify(key)}]`,
            inner,
            kind,
          ]),
        )
      : { path, value, expected: "an object" };

/** An array whose every item is of one kind. */
const arrayOf =
  (kind: Kind): Kind =>
  (value, path) =>
    Array.isArray(value)
      ? findMismatch(
          value.map((item, index) => [`${path}[${index}]`, item, kind]),
        )
      : { path, value, expected: "an array" };

/**
 * An object whose named members, where it has them, are each of a kind. A
 * member it does not have is the option left unset, and a member that is not
 * named is one no compile reads.
 */
const objectWith =
  (members: Record<string, Kind>): Kind =>
  (value, path) =>
    isObject(value)
      ? findMismatch(
          Object.entries(members)
            .filter(([name]) => value[name] !== undefined)
            .map(([name, kind]) => [`${path}.${name}`, value[name], kind]),
        )
      : { path, value, expected: "an object" };

/** Every option that shapes the schema, with what an artifact states it as. */
const SCHEMA_OPTION_KINDS = {
  mappings: recordOf(
    objectWith({
      graphqlName: A_STRING,
      singular: A_BOOLEAN,
      abstract: A_BOOLEAN,
      embeddable: A_BOOLEAN,
      inverse: objectWith({ graphqlName: A_STRING }),
    } satisfies Record<keyof CustomMapping, Kind>),
  ),
  relay: A_BOOLEAN,
  incremental: A_BOOLEAN,
  nonNullOverrides: recordOf(arrayOf(A_STRING)),
  mode: oneOf("auto", "annotated", "explicit"),
  prefixing: oneOf("none", "all"),
  validationReport: A_BOOLEAN,
  provider: A_STRING,
  revision: A_STRING,
  standardVocabFields: recordOf(recordOf(A_STRING)),
} satisfies Record<keyof SchemaOptions, Kind>;

const SCHEMA_OPTION_NAMES = Object.keys(
  SCHEMA_OPTION_KINDS,
) as (keyof SchemaOptions)[];

/** The definition of each thing extensions define, by its schema coordinate. */
const EXTENSION_DEFINITIONS_KIND = recordOf(A_STRING);

/** A value as a message shows it: as JSON, cut where it runs long. */
const show = (value: unknown): string => {
  const text = String(JSON.stringify(value));
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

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
 * Serialize what a compile gave (plus the fingerprint of the sources it was
 * built from) to the JSON artifact format — the input for artifact boots
 * via compileFromExtraction.
 *
 * `compiled` is the result of `compile`, or of an earlier boot: its
 * extraction is written with the schema options it was compiled with and what
 * its extensions defined, so the artifact cannot state another schema than
 * the one that was built. Code that assembles an extraction by hand states
 * the three members itself.
 */
export const serializeExtraction = (
  compiled: Pick<
    CompilerResult,
    "extraction" | "schemaOptions" | "extensionDefinitions"
  >,
  sourcesHash: string,
): string => {
  const { extraction, schemaOptions, extensionDefinitions } = compiled;
  return JSON.stringify(
    {
      version: ARTIFACT_VERSION,
      sourcesHash,
      options: {
        mappings: schemaOptions.mappings,
        relay: schemaOptions.relay,
        incremental: schemaOptions.incremental,
        nonNullOverrides: schemaOptions.nonNullOverrides,
        mode: schemaOptions.mode,
        prefixing: schemaOptions.prefixing,
        validationReport: schemaOptions.validationReport,
        provider: schemaOptions.provider,
        revision: schemaOptions.revision,
        standardVocabFields: schemaOptions.standardVocabFields,
      } satisfies Record<keyof SchemaOptions, unknown>,
      extensionDefinitions,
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
};

/**
 * Parse a serialized extraction artifact (JSON text or already-parsed
 * object) back into a RawExtraction, its sources fingerprint, the options
 * that shape its schema and what its extensions defined.
 * Throws when the artifact's format version is not the supported one, and
 * when it does not state every schema option or what its extensions defined:
 * neither has a default here. Throws too when one of them, or a value inside
 * one, is not the kind of value it must be, as in an artifact changed by
 * hand: a boot would read it as another value than the one written. That
 * message has a line for each option that holds such a value, which names
 * the first.
 */
export const deserializeExtraction = (
  artifact: string | SerializedExtraction,
): {
  extraction: RawExtraction;
  sourcesHash: string;
  options: Required<SchemaOptions>;
  extensionDefinitions: Record<string, string>;
} => {
  const parsed: SerializedExtraction =
    typeof artifact === "string" ? JSON.parse(artifact) : artifact;
  if (parsed.version !== ARTIFACT_VERSION) {
    throw new Error(
      `ke-graphql: extraction artifact version ${show(parsed.version)} is not supported (expected ${ARTIFACT_VERSION}) — regenerate it`,
    );
  }
  // Typed as present, but the artifact is JSON that other code may have
  // written or changed.
  const { options, extensionDefinitions } =
    parsed as Partial<SerializedExtraction>;
  if (!isObject(options)) {
    throw new Error(
      "ke-graphql: extraction artifact states no `options`, the options that shape its schema — regenerate it",
    );
  }
  const unstated = SCHEMA_OPTION_NAMES.filter(
    (name) => options[name] === undefined || options[name] === null,
  );
  if (unstated.length > 0) {
    throw new Error(
      `ke-graphql: the \`options\` of the extraction artifact state no value for ${unstated.map((name) => `\`${name}\``).join(", ")}, and a boot applies no default — regenerate the artifact; or, if its options were replaced, leave out a replacement that is \`undefined\`, which erases the value`,
    );
  }
  if (extensionDefinitions === undefined || extensionDefinitions === null) {
    throw new Error(
      "ke-graphql: extraction artifact states no `extensionDefinitions`, what its extensions defined — regenerate it",
    );
  }
  const mismatches = [
    ...SCHEMA_OPTION_NAMES.map((name) =>
      SCHEMA_OPTION_KINDS[name](options[name], `options.${name}`),
    ),
    EXTENSION_DEFINITIONS_KIND(extensionDefinitions, "extensionDefinitions"),
  ].filter((mismatch) => mismatch !== undefined);
  if (mismatches.length > 0) {
    throw new Error(
      [
        "ke-graphql: the extraction artifact holds values of another kind than they must be:",
        ...mismatches.map(
          ({ path, value, expected }) =>
            `  ${path} is ${show(value)}, where ${expected} is expected`,
        ),
        "Regenerate the artifact, giving the compile a value of that kind if this one came from its options; or, if the artifact was changed on purpose, state a value of that kind there.",
      ].join("\n"),
    );
  }
  return {
    sourcesHash: parsed.sourcesHash,
    options,
    extensionDefinitions,
    extraction: {
      classes: parsed.classes,
      properties: parsed.properties,
      inverses: parsed.inverses,
      functionals: new Set(parsed.functionals),
      datatypes: parsed.datatypes,
      namespaces: new Map(parsed.namespaces),
      // An extraction assembled by hand may leave the field out: with [],
      // Pass 2 raises no deferred warning.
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
      // Optional in the same way: absent, there are no annotations. An
      // artifact of an earlier format never gets here, it is refused above.
      graphqlAnnotations: parsed.graphqlAnnotations ?? [],
    },
  };
};
