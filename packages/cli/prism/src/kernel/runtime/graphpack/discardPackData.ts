import { rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";

/**
 * Discard a pack's data file and its checksum, so the pack is not complete
 * and the next build of the same sources writes it instead of reusing it.
 *
 * @param dir - The pack directory whose data was refused.
 * @note Impure — removes `data.nq` and `data.nq.sha256`. A file that is
 *   already gone, or cannot be removed, is left: the caller is already
 *   reporting the pack as unavailable.
 */
export default function discardPackData(dir: string): void {
  for (const file of [DATA_FILE, DATA_FILE_SHA256]) {
    try {
      rmSync(join(dir, file), { force: true });
    } catch {
      // Nothing more to do here: the read is refused either way.
    }
  }
}
