import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import discardPackData from "./discardPackData.js";
import { DATA_FILE, DATA_FILE_SHA256, type Manifest } from "./types.js";

/**
 * Read the checksum kept beside a pack's data file.
 *
 * @param dir - The pack directory.
 * @returns The checksum, or `undefined` when the file is absent or
 *   unreadable: the data is then parsed strictly.
 * @note Impure — reads from disk, the only place the checksum is kept.
 */
function readPackChecksum(dir: string): string | undefined {
  try {
    return readFileSync(join(dir, DATA_FILE_SHA256), "utf-8").trim();
  } catch {
    return undefined;
  }
}

/**
 * What loading a pack's store came to: the store, or why the pack's data was
 * refused and discarded.
 */
export type LoadedPackStore =
  { readonly store: Store } | { readonly refused: string };

/**
 * Make a store from a pack directory's data file. No Turtle is parsed: the
 * store holds what the file holds. Both readers of a pack (the session boot
 * and the serve worker) get their store here, so they agree on how the
 * checksum is used and on what happens to data that cannot be served. It
 * imports ke, so it is reached only behind a dynamic import (a store boot),
 * never on the storeless fast path.
 *
 * Data that is refused is discarded. The completeness gate only looks at
 * the size of the data file, so refused data left in place would be reused
 * by the very rebuild the refusal recommends; without it the pack is
 * incomplete, and the next build writes it.
 *
 * Only data that is itself at fault is refused. The engine throws a plain
 * `Error` for every failure, so a file it cannot parse is not told from
 * another failure by the error. The checksum tells them apart: text that
 * matches the checksum the build wrote is the build's own, a rebuild of the
 * same sources would write the same bytes, and a failure to load it is
 * rethrown with the files kept. Text that does not match, or has no
 * checksum, is not the build's, and is discarded when it does not load. A
 * data file and a checksum written together by something other than the
 * build, holding text that does not load, are kept.
 *
 * @param dir - The pack directory.
 * @param manifest - The pack's manifest, for the prefixes it was built with.
 * @returns The store, or the reason `data.nq` was refused: it is missing, or
 *   it does not match its checksum and is not N-Quads the store can load.
 * @throws Error when `data.nq` exists and cannot be read, or matches its
 *   checksum and the store still cannot be made. Nothing is discarded.
 * @note Impure — reads the data file from disk and creates a store. It
 *   leaves a directory whose data it loads as it found it, and removes
 *   `data.nq` and its checksum when it refuses them.
 */
export default async function loadPackStore(
  dir: string,
  manifest: Manifest,
): Promise<LoadedPackStore> {
  const corrupt = `The pack at ${dir} has a corrupt data cache.`;
  let nquads: string;
  try {
    nquads = readFileSync(join(dir, DATA_FILE), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    discardPackData(dir);
    return { refused: corrupt };
  }
  // A store holds terms a strict parse refuses, and so does its text: text
  // that matches the checksum loads without those checks.
  const trusted =
    readPackChecksum(dir) === createHash("sha256").update(nquads).digest("hex");
  try {
    const store = await createStore({
      sources: [
        { content: nquads, format: "nquads", path: DATA_FILE, trusted },
      ],
      prefixes: { ...manifest.prefixes },
    });
    return { store };
  } catch (error) {
    if (trusted) throw error;
    discardPackData(dir);
    return { refused: corrupt };
  }
}
