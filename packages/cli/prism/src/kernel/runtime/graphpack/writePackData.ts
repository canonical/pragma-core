import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";

/**
 * Write a store's quads into a pack directory, with their checksum.
 *
 * @param dir - The directory being built into a pack.
 * @param nquads - The text `store.serialize()` returned.
 * @note Impure — writes `data.nq` and `data.nq.sha256`, the two files a pack
 *   keeps its graph in.
 */
export default function writePackData(dir: string, nquads: string): void {
  writeFileSync(join(dir, DATA_FILE), nquads, "utf-8");
  writeFileSync(
    join(dir, DATA_FILE_SHA256),
    createHash("sha256").update(nquads).digest("hex"),
    "utf-8",
  );
}
