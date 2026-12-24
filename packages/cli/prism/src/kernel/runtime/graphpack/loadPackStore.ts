import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";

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
 * Make a store from a pack directory's data file. No Turtle is parsed: the
 * store holds what the file holds. Both readers of a pack (the session boot
 * and the serve worker) get their store here, so they agree on how the
 * checksum is used. It imports ke, so it is reached only behind a dynamic
 * import (a store boot), never on the storeless fast path.
 *
 * @param dir - The pack directory.
 * @param prefixes - The prefixes the pack was built with.
 * @returns The store.
 * @throws Error when `data.nq` is missing, or is not N-Quads the store can
 *   load.
 * @note Impure — reads the data file from disk and creates a store. It
 *   writes nothing: a pack directory is the same after a read as before it.
 */
export default async function loadPackStore(
  dir: string,
  prefixes: Readonly<Record<string, string>>,
): Promise<Store> {
  const nquads = readFileSync(join(dir, DATA_FILE), "utf-8");
  try {
    return await createStore({
      sources: [
        {
          content: nquads,
          format: "nquads",
          path: DATA_FILE,
          // A store holds terms a strict parse refuses, and so does its
          // text: text that matches the checksum the build wrote is the
          // build's own, and loads without those checks.
          trusted:
            readPackChecksum(dir) ===
            createHash("sha256").update(nquads).digest("hex"),
        },
      ],
      prefixes: { ...prefixes },
    });
  } catch (error) {
    throw new Error(
      `ke: the dump cannot be loaded: ${(error as Error).message}`,
      { cause: error },
    );
  }
}
