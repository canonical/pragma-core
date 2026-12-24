import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CompileOptions,
  type CompilerResult,
  compileFromExtraction,
} from "@canonical/ke-graphql";
import { SCHEMA_FILE } from "./types.js";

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
 * @param dir - The pack directory.
 * @param options - `validationReport: false` leaves the validation report out
 *   of the schema, for a reader whose store never validates itself.
 * @returns The compiled schema and its context factory.
 * @throws Error when `schema.json` cannot be read, is not JSON, or holds an
 *   extraction the engine does not compile.
 * @note Impure — reads the schema file from disk.
 */
export default function loadPackSchema(
  dir: string,
  options: Pick<CompileOptions, "validationReport"> = {},
): CompilerResult {
  return compileFromExtraction(readFileSync(join(dir, SCHEMA_FILE), "utf-8"), {
    ...options,
    loaderCache: "process",
  });
}
