import extract from "./extract.js";
import runPasses from "./runPasses.js";
import type {
  CompilerResult,
  CompileSource,
  SchemaPluginOptions,
} from "./types.js";

/**
 * Run the full seven-pass pipeline against a store: a ke Store, or the
 * PluginContext a plugin hook receives.
 *
 * Every pass runs to completion and contributes diagnostics (the tsc
 * model — nothing aborts mid-pipeline), but ANY error-severity diagnostic
 * refuses the compile: a CompilationError carrying the full list is thrown.
 * A schema minus silently dropped fields must never be served, so a boot
 * dies loudly instead. Warnings and infos surface in result.diagnostics
 * while the schema builds; the consumer decides its policy for those.
 *
 * @note Impure — Pass 1 executes SPARQL queries against the store and asks
 * it to describe its SHACL shapes.
 */
export default async function compile(
  source: CompileSource,
  options: SchemaPluginOptions = {},
): Promise<CompilerResult> {
  const extracted = await extract(source);
  return runPasses(extracted.output, options, {
    diagnostics: extracted.diagnostics,
  });
}
