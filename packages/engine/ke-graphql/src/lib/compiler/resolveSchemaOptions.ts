import {
  DEFAULT_MODE,
  DEFAULT_PREFIXING,
  DEFAULT_PROVIDER,
  DEFAULT_REVISION,
} from "./constants.js";
import type { SchemaOptions } from "./types.js";

/**
 * State every option that shapes the schema: the value that was given, or the
 * default where none was. The passes of a compile take the result, so the
 * defaults are applied here once. Pure.
 */
export default function resolveSchemaOptions(
  options: SchemaOptions,
): Required<SchemaOptions> {
  return {
    mappings: options.mappings ?? {},
    relay: options.relay ?? true,
    incremental: options.incremental ?? false,
    nonNullOverrides: options.nonNullOverrides ?? {},
    mode: options.mode ?? DEFAULT_MODE,
    prefixing: options.prefixing ?? DEFAULT_PREFIXING,
    validationReport: options.validationReport ?? true,
    provider: options.provider ?? DEFAULT_PROVIDER,
    revision: options.revision ?? DEFAULT_REVISION,
    standardVocabFields: options.standardVocabFields ?? {},
  } satisfies Record<keyof SchemaOptions, unknown>;
}
