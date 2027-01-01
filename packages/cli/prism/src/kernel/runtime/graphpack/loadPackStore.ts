import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createStore, type Engine, type Store } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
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
 * Whether the engine can make a store at all, asked after it failed to make
 * one from a pack's data: an empty store needs the engine and nothing else.
 *
 * @param engine - The engine that failed.
 * @returns `false` when the engine fails with no data to blame.
 * @note Impure — creates a store.
 */
async function engineMakesStores(engine: Engine): Promise<boolean> {
  try {
    await createStore({ engine, sources: [] });
    return true;
  } catch {
    return false;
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
 * incomplete, and the next build writes it. The files are removed only
 * while the data file still holds the text that was refused: a build that
 * published new data while the store was being made keeps it.
 *
 * Only data that is itself at fault is refused. The engine throws a plain
 * `Error` for every failure, so a file it cannot parse is not told from
 * another failure by the error. The engine is asked instead: when it cannot
 * make the store from the data, it is asked for an empty store. An engine
 * that makes one is sound, so the data is at fault, whether or not it
 * matches its checksum, and is discarded. An engine that cannot make even
 * an empty store is at fault itself: the failure is rethrown and the files
 * are kept.
 *
 * Data cut at a line end is well-formed N-Quads, so the store loads it and
 * would serve a partial graph. When the manifest records the triple count
 * of the build, the store must hold at least that many. More is tolerated:
 * a change in how the engine counts must not make every pack unavailable.
 *
 * @param dir - The pack directory.
 * @param manifest - The pack's manifest, for the prefixes it was built with
 *   and the triple count it recorded.
 * @returns The store, or the reason `data.nq` was refused: it is missing,
 *   it is not N-Quads the store can load, or it holds fewer triples than
 *   the manifest records.
 * @throws Error when `data.nq` exists and cannot be read, or when the
 *   engine cannot load or cannot make any store. Nothing is discarded.
 * @note Impure — reads the data file from disk, loads the engine and creates
 *   a store. It leaves a directory whose data it loads as it found it, and
 *   removes `data.nq` and its checksum when it refuses them.
 */
export default async function loadPackStore(
  dir: string,
  manifest: Manifest,
): Promise<LoadedPackStore> {
  const corrupt = `The pack at ${dir} has a corrupt data cache`;
  let nquads: string;
  try {
    nquads = readFileSync(join(dir, DATA_FILE), "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    discardPackData(dir);
    return { refused: `${corrupt}.` };
  }
  // A store holds terms a strict parse refuses, and so does its text: text
  // that matches the checksum loads without those checks.
  const trusted =
    readPackChecksum(dir) === createHash("sha256").update(nquads).digest("hex");
  // Loaded after the files are read, so nothing can publish other data
  // between the two reads; and outside the `try`, since an engine that cannot
  // load says nothing about the data.
  const engine = await loadEngine();
  let store: Store;
  try {
    store = await createStore({
      engine,
      sources: [
        { content: nquads, format: "nquads", label: DATA_FILE, trusted },
      ],
      prefixes: { ...manifest.prefixes },
    });
  } catch (error) {
    if (!(await engineMakesStores(engine))) throw error;
    discardPackData(dir, nquads);
    return { refused: `${corrupt}.` };
  }
  // `store.size` is the quad count Oxigraph keeps, and equals the count of
  // the union graph the build recorded: Oxigraph does not deduplicate a
  // triple repeated across graphs (checked against 0.5.6). It leaves out
  // ke's validation graph, which a pack store never has.
  if (manifest.tripleCount !== undefined && store.size < manifest.tripleCount) {
    discardPackData(dir, nquads);
    return {
      refused: `${corrupt} (expected at least ${manifest.tripleCount} triples, loaded ${store.size}).`,
    };
  }
  return { store };
}
