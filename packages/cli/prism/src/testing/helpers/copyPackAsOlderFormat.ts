/**
 * Test helper: a copy of a built pack as an earlier version left it in the
 * cache, whose `schema.json` states the extraction format before the one the
 * engine reads and, as that format did, neither the options of its schema nor
 * the fields of its extensions.
 *
 * The copy sits under another content hash, as such a pack does: the hash
 * covers the extraction format. Editing the pack in place would keep its
 * hash, and the next build would reuse the edited directory as complete.
 */

import { createHash } from "node:crypto";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ARTIFACT_VERSION } from "@canonical/ke-graphql";
import {
  INDEX_FILE,
  MANIFEST_FILE,
  SCHEMA_FILE,
} from "../../kernel/runtime/graphpack/types.js";
import { packDir } from "../../kernel/runtime/paths.js";

/**
 * Copy the pack in `dir` to a directory of its own, in the older format.
 *
 * @param dir - A complete pack directory.
 * @returns The copy's directory, its content hash, and the extraction format
 *   it states.
 * @note Impure — writes the copy into the pack cache.
 */
export default function copyPackAsOlderFormat(dir: string): {
  dir: string;
  contentHash: string;
  version: number;
} {
  const version = ARTIFACT_VERSION - 1;
  const contentHash = createHash("sha256").update(basename(dir)).digest("hex");
  const copy = packDir(contentHash);
  cpSync(dir, copy, { recursive: true });
  const rewrite = (file: string, fields: object) => {
    const path = join(copy, file);
    writeFileSync(
      path,
      JSON.stringify({ ...JSON.parse(readFileSync(path, "utf-8")), ...fields }),
    );
  };
  rewrite(SCHEMA_FILE, {
    version,
    options: undefined,
    extensionDefinitions: undefined,
  });
  rewrite(INDEX_FILE, { contentHash });
  rewrite(MANIFEST_FILE, { contentHash });
  return { dir: copy, contentHash, version };
}
