import { deserializeExtraction } from "./artifact.js";
import runPasses from "./runPasses.js";
import type {
  CompilerResult,
  RuntimeOptions,
  SchemaOptions,
  SerializedExtraction,
} from "./types.js";

/** A definition as a message shows it: each of its lines, set in. */
const indent = (definition: string): string[] =>
  definition.split("\n").map((line) => `      ${line}`);

const REMEDY =
  "Pass compileFromExtraction the `extensions` that `compile` was given, or build the artifact again with those of this boot. An artifact built by another version of ke-graphql is built again too: it holds each definition as that version printed it.";

/**
 * Rebuild the executable schema from a precomputed extraction artifact —
 * Passes 2-7 only, pure JS, no store. validateSchema/printSchema are skipped
 * by default (assumeValid): the artifact was validated when it was built.
 *
 * The options that shape the schema are read from the artifact, so a boot
 * gives the schema that was built. `options` takes the run-time ones only:
 * the `never` fields make the compiler refuse a schema option, in a variable
 * as in a literal, and one passed from untyped code is ignored.
 *
 * `extensions` are functions, which the artifact does not hold: it holds
 * what they defined, the fields they added to the schema's types and the
 * types they brought, each as SDL prints it. A schema built with them has
 * them again only when they are passed here. A boot whose extensions define
 * another field or type than the artifact holds, or the same one with
 * another text (another type, argument, member, description or
 * deprecation), or the fields of a type in another order, or nothing, would
 * serve another schema than the one that was built, and is refused. What is not compared is what no text holds, the
 * functions: the resolver of a field, the `resolveType` and `isTypeOf` of a
 * type, the `serialize` and `parseValue` of a scalar, the value behind an
 * enum member's name. A boot that passes the same definitions with other
 * functions serves the same schema with other answers.
 *
 * @throws Error when the artifact is not one `deserializeExtraction` reads,
 *   or when the boot's extensions do not define what it holds. The message
 *   lists each difference on lines of its own.
 */
export default function compileFromExtraction(
  artifact: string | SerializedExtraction,
  options: RuntimeOptions & { [Field in keyof SchemaOptions]?: never } = {},
  { assumeValid = true }: { assumeValid?: boolean } = {},
): CompilerResult {
  const {
    extraction,
    options: schemaOptions,
    extensionDefinitions,
  } = deserializeExtraction(artifact);
  // Named one by one, so that a schema option from untyped code stays out.
  const runtimeOptions = {
    extensions: options.extensions,
    onRuntimeWarning: options.onRuntimeWarning,
    loaderCache: options.loaderCache,
    processCacheSize: options.processCacheSize,
  } satisfies Record<keyof RuntimeOptions, unknown>;
  const result = runPasses(
    extraction,
    { ...schemaOptions, ...runtimeOptions },
    { skipValidation: assumeValid },
  );
  const compiled = new Map(Object.entries(extensionDefinitions));
  const booted = new Map(Object.entries(result.extensionDefinitions));
  const missing = [...compiled.keys()].filter(
    (coordinate) => !booted.has(coordinate),
  );
  if (booted.size === 0 && missing.length > 0) {
    throw new Error(
      [
        "ke-graphql: the extraction artifact was compiled with extensions, and this boot was given none, or some that define nothing. It does not define:",
        ...missing.map((coordinate) => `  ${coordinate}`),
        REMEDY,
      ].join("\n"),
    );
  }
  const differences = [
    ...missing.map((coordinate) => [`  ${coordinate} is not defined`]),
    ...[...booted].flatMap(([coordinate, definition]) => {
      const atCompile = compiled.get(coordinate);
      if (atCompile === undefined) {
        return [[`  ${coordinate} is defined, and was not at the compile`]];
      }
      return atCompile === definition
        ? []
        : [
            [
              `  ${coordinate} is defined as`,
              ...indent(definition),
              "    and was at the compile",
              ...indent(atCompile),
            ],
          ];
    }),
  ];
  // The same definitions in another order are another schema: its SDL and
  // its introspection list the fields of a type in the order they are given.
  const order = [...booted.keys()].join(", ");
  const orderAtCompile = [...compiled.keys()].join(", ");
  const reordered =
    differences.length === 0 && order !== orderAtCompile
      ? [
          "  the fields of a type are given in another order:",
          `      ${order}`,
          "    and were at the compile",
          `      ${orderAtCompile}`,
        ]
      : [];
  if (differences.length > 0 || reordered.length > 0) {
    throw new Error(
      [
        "ke-graphql: the extensions of this boot are not defined as the extraction artifact holds those of its compile:",
        ...differences.flat(),
        ...reordered,
        REMEDY,
      ].join("\n"),
    );
  }
  return result;
}
