/**
 * A pack's store dump on disk: `data.nq` and the checksum beside it.
 *
 * ke hands a store's quads over as N-Quads text and makes a store from that
 * text; it reads and writes no file for it. These functions are the one
 * place the pack's dump files are written, read and discarded, so the build
 * and both readers (the session boot and the serve worker) agree on their
 * names and on how the checksum is used.
 *
 * Reached only behind a dynamic import (a build or a store boot), never on
 * the storeless fast path: it imports ke.
 */

import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";

/**
 * Write a store's dump into a pack directory, with its checksum.
 *
 * @param dir - The directory being built into a pack.
 * @param nquads - The text `store.dump()` returned.
 * @note Impure — writes `data.nq` and `data.nq.sha256`, the two files a pack
 *   keeps its graph in.
 */
export function writePackDump(dir: string, nquads: string): void {
  writeFileSync(join(dir, DATA_FILE), nquads, "utf-8");
  writeFileSync(
    join(dir, DATA_FILE_SHA256),
    createHash("sha256").update(nquads).digest("hex"),
    "utf-8",
  );
}

/**
 * Read the checksum kept beside a pack's dump.
 *
 * @param dir - The pack directory.
 * @returns The checksum, or `undefined` when the file is absent or
 *   unreadable: the dump is then parsed strictly.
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
 * Make a store from a pack directory's dump. No source is parsed: the store
 * holds what the dump holds.
 *
 * @param dir - The pack directory.
 * @param prefixes - The prefixes the pack was built with.
 * @returns The store.
 * @throws Error when `data.nq` is missing, or is not N-Quads the store can
 *   load.
 * @note Impure — reads the dump from disk and creates a store. It writes
 *   nothing: a pack directory is the same after a read as before it.
 */
export function loadPackStore(
  dir: string,
  prefixes: Readonly<Record<string, string>>,
): Promise<Store> {
  const nquads = readFileSync(join(dir, DATA_FILE), "utf-8");
  return createStore({
    sources: [],
    prefixes: { ...prefixes },
    dump: { nquads, sha256: readPackChecksum(dir) },
  });
}

/**
 * Discard a pack's dump and its checksum, so the pack is no longer complete
 * and the next build of the same sources rebuilds it instead of reusing it.
 *
 * @param dir - The pack directory whose dump was refused.
 * @note Impure — removes `data.nq` and `data.nq.sha256`. A file that is
 *   already gone, or cannot be removed, is left: the caller is already
 *   reporting the pack as unavailable.
 */
export function discardPackDump(dir: string): void {
  for (const file of [DATA_FILE, DATA_FILE_SHA256]) {
    try {
      rmSync(join(dir, file), { force: true });
    } catch {
      // Nothing more to do here: the read is refused either way.
    }
  }
}
