import { deserializeExtraction } from "./artifact.js";
import runPasses from "./runPasses.js";
import type {
  CompilerResult,
  RuntimeOptions,
  SchemaOptions,
  SerializedExtraction,
} from "./types.js";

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
 * them again only when they are passed here.
 *
 * @throws Error when the artifact is not one `deserializeExtraction` reads.
 */
export default function compileFromExtraction(
  artifact: string | SerializedExtraction,
  options: RuntimeOptions & { [Field in keyof SchemaOptions]?: never } = {},
  { assumeValid = true }: { assumeValid?: boolean } = {},
): CompilerResult {
  const { extraction, options: schemaOptions } =
    deserializeExtraction(artifact);
  // Named one by one, so that a schema option from untyped code stays out.
  const runtimeOptions = {
    extensions: options.extensions,
    onRuntimeWarning: options.onRuntimeWarning,
    loaderCache: options.loaderCache,
    processCacheSize: options.processCacheSize,
  } satisfies Record<keyof RuntimeOptions, unknown>;
  return runPasses(
    extraction,
    { ...schemaOptions, ...runtimeOptions },
    { skipValidation: assumeValid },
  );
}
