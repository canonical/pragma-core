import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ARTIFACT_VERSION,
  type CompilerResult,
  compileFromExtraction,
  type SchemaOptions,
  type SerializedExtraction,
} from "@canonical/ke-graphql";
import { SCHEMA_FILE } from "./types.js";

/**
 * What loading a pack's schema came to: the compiled schema, or why the
 * schema file was refused.
 */
export type LoadedPackSchema =
  { readonly compiled: CompilerResult } | { readonly refused: string };

/**
 * Compile a pack directory's schema file. The schema is rebuilt from the
 * extraction the pack holds: no store is needed and no SPARQL runs. Both
 * readers of a pack (the session boot and the serve worker) get their schema
 * here. It imports ke-graphql, so it is reached only behind a dynamic import
 * (a store boot), never on the storeless fast path.
 *
 * The loader caches are shared by every context made for one store
 * (`loaderCache: "process"`), which keeps repeated reads fast. That is sound
 * because a store does not change once it is made.
 *
 * The options that shape a schema are part of the extraction, and a pack
 * holds one extraction for both readers. A reader that needs another schema
 * than the pack states has it compiled from a copy of the extraction with its
 * own options in place: the file is left as it is. An option given as
 * `undefined` replaces nothing, so the pack's own value stays.
 *
 * Only a file of another extraction format is refused: the engine reads one
 * format, and its message names the two. The format is part of a pack's
 * content hash, so a build of the same sources writes a new directory beside
 * the refused one, which is left for the version that built it. A file of the
 * engine's own format that does not compile is a fault, and is thrown.
 *
 * @param dir - The pack directory.
 * @param options - The options that replace those the pack states:
 *   `validationReport: false` leaves the validation report out of the schema,
 *   for a reader whose store never validates itself.
 * @returns The compiled schema with its context factory, or the reason
 *   `schema.json` was refused: it holds an extraction of another format than
 *   the engine reads.
 * @throws Error when `schema.json` cannot be read, is not JSON, or holds an
 *   extraction of the engine's own format that does not compile.
 * @note Impure — reads the schema file from disk.
 */
export default function loadPackSchema(
  dir: string,
  options: Pick<SchemaOptions, "validationReport"> = {},
): LoadedPackSchema {
  const artifact: SerializedExtraction = JSON.parse(
    readFileSync(join(dir, SCHEMA_FILE), "utf-8"),
  );
  // Named one by one, and only when given: spreading an `undefined` over
  // the pack's value would erase it, and the boot would refuse the artifact.
  const replaced =
    options.validationReport === undefined
      ? {}
      : { validationReport: options.validationReport };
  try {
    return {
      compiled: compileFromExtraction(
        { ...artifact, options: { ...artifact.options, ...replaced } },
        { loaderCache: "process" },
      ),
    };
  } catch (error) {
    if (artifact.version === ARTIFACT_VERSION) throw error;
    return {
      refused: `The pack at ${dir} cannot be read: ${(error as Error).message}.`,
    };
  }
}
