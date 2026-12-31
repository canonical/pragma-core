import {
  DEFAULT_MODE,
  DEFAULT_PREFIXING,
  DEFAULT_PROVIDER,
  DEFAULT_REVISION,
} from "./constants.js";
import freezeDeep from "./freezeDeep.js";
import type { DeepReadonly, SchemaOptions } from "./types.js";

/**
 * A copy of the value of an option that is an object, sharing nothing with
 * it.
 *
 * @throws Error when the value holds what cannot be copied, such as a
 *   function: the message names the option.
 */
const copy = <Value>(name: keyof SchemaOptions, value: Value): Value => {
  try {
    return structuredClone(value);
  } catch (cause) {
    throw new Error(
      `ke-graphql: the schema option \`${name}\` must be plain data, and holds a value that is not (${cause}) — give it objects, arrays, strings and booleans only: a compile keeps a copy of its schema options, and an extraction artifact stores them as JSON`,
      { cause },
    );
  }
};

/**
 * State every option that shapes the schema: the value that was given, or the
 * default where none was. The passes of a compile and the extraction artifact
 * both take the result, so the defaults are applied here once and an artifact
 * holds the value the compile used.
 *
 * The result is a frozen copy. It shares no object with `options`, so a
 * change to what the caller gave reaches neither the schema nor an artifact
 * written later, and a write to the result throws. Pure.
 *
 * @throws Error when `mappings`, `nonNullOverrides` or `standardVocabFields`
 *   holds a value that is not plain data.
 */
export default function resolveSchemaOptions(
  options: SchemaOptions,
): DeepReadonly<Required<SchemaOptions>> {
  return freezeDeep({
    mappings: copy("mappings", options.mappings ?? {}),
    relay: options.relay ?? true,
    incremental: options.incremental ?? false,
    nonNullOverrides: copy("nonNullOverrides", options.nonNullOverrides ?? {}),
    mode: options.mode ?? DEFAULT_MODE,
    prefixing: options.prefixing ?? DEFAULT_PREFIXING,
    validationReport: options.validationReport ?? true,
    provider: options.provider ?? DEFAULT_PROVIDER,
    revision: options.revision ?? DEFAULT_REVISION,
    standardVocabFields: copy(
      "standardVocabFields",
      options.standardVocabFields ?? {},
    ),
  } satisfies Record<keyof SchemaOptions, unknown>);
}
