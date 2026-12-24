import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";

/**
 * Whether a pack's data file still holds the text that was refused. A file
 * that is gone or cannot be read does not.
 *
 * @note Impure — reads `data.nq` from disk.
 */
function holdsRefusedText(dir: string, refused: string): boolean {
  try {
    return readFileSync(join(dir, DATA_FILE), "utf-8") === refused;
  } catch {
    return false;
  }
}

/**
 * Discard a pack's data file and its checksum, so the pack is not complete
 * and the next build of the same sources writes it instead of reusing it.
 *
 * A store takes time to make, and a build can publish new data into the
 * directory meanwhile. A caller that refuses text it read earlier passes
 * the text, and the files are removed only while `data.nq` still holds it.
 *
 * @param dir - The pack directory whose data was refused.
 * @param refused - The text that was refused, when the caller read it
 *   before an `await`. Left out, the files are removed whatever they hold.
 * @note Impure — removes `data.nq` and `data.nq.sha256`. A file that is
 *   already gone, or cannot be removed, is left: the caller is already
 *   reporting the pack as unavailable.
 */
export default function discardPackData(dir: string, refused?: string): void {
  if (refused !== undefined && !holdsRefusedText(dir, refused)) return;
  for (const file of [DATA_FILE, DATA_FILE_SHA256]) {
    try {
      rmSync(join(dir, file), { force: true });
    } catch {
      // Nothing more to do here: the read is refused either way.
    }
  }
}
