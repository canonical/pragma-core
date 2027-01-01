/**
 * Build a content-addressed pack from RDF source inputs.
 *
 * This is the ONE place the live ke-graphql 7-pass `compile` runs (~210 ms):
 * building is when we can afford it. The store is created once (parsing the
 * TTL), its n-quads dump is written as `data.nq`, the schema is
 * extracted and serialized, the entity index is built, and a manifest is
 * written LAST so the directory is only ever observed complete. Writes go to a
 * temp directory and are atomically renamed into `packs/v<format>/<contentHash>/`, so a
 * crashed build never leaves a half-written pack; a hash whose directory is
 * already complete is reused untouched.
 *
 * Reached only behind a dynamic import (`sources update`), never on the
 * storeless fast path.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createStore, DEFINITIONS_GRAPH } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { compile, serializeExtraction } from "@canonical/ke-graphql";
import { packIsOlderThanCli } from "../packVersion.js";
import { packDir } from "../paths.js";
import { buildIndex } from "./buildIndex.js";
import { contentHash, hashSources } from "./hash.js";
import { packIsComplete, readManifest } from "./manifest.js";
import {
  INDEX_FILE,
  MANIFEST_FILE,
  type Manifest,
  SCHEMA_FILE,
  STORIES_FILE,
} from "./types.js";
import writePackData from "./writePackData.js";

/** One RDF source to build into a pack. */
export interface BuildPackInput {
  /** Stable path label — part of the content hash. */
  readonly path: string;
  /** Raw RDF content. */
  readonly content: string;
}

/** Provenance and options for a pack build. */
export interface BuildPackOptions {
  readonly name: string;
  /** The building CLI's version, recorded in the manifest (see `Manifest`). */
  readonly version: string;
  /** The config `packs` ref (verbatim) or a label. */
  readonly sourceRef: string;
  /** Prefixes the store (and every query) is built with. */
  readonly prefixes?: Readonly<Record<string, string>>;
  /**
   * The `stories/*.json` files the resolved packages ship, as raw text. Hash
   * inputs like any other source — a story-only edit is a new pack, and a set
   * of packages shipping none keeps the hash it had before stories existed, so
   * no cached pack is invalidated by rehashing.
   */
  readonly stories?: readonly BuildPackInput[];
}

/** The outcome of a pack build (or cache hit). */
export interface BuildPackResult {
  readonly dir: string;
  readonly contentHash: string;
  readonly manifest: Manifest;
  /** True when an already-complete pack was reused rather than rebuilt. */
  readonly reused: boolean;
}

/**
 * Build (or reuse) the pack for a set of source inputs.
 *
 * @param inputs - The RDF sources (path + content).
 * @param options - Provenance, the prefixes to build with, and the packages'
 *   carried read stories.
 * @returns The pack directory, its content hash, and whether it was reused.
 * @note Impure — creates a store, compiles the schema, writes the pack.
 */
export async function buildPack(
  inputs: readonly BuildPackInput[],
  options: BuildPackOptions,
): Promise<BuildPackResult> {
  const stories = options.stories ?? [];
  const hash = await contentHash(
    [...inputs, ...stories].map((input) => ({
      path: input.path,
      content: input.content,
    })),
  );
  const dir = packDir(hash);

  // Reuse only a COMPLETE pack (manifest + non-empty dump). A pack whose dump
  // is missing or emptied must rebuild, not be reused. A dump that is not
  // n-quads is not seen here (the gate reads sizes only): the read that
  // refuses it removes it, which makes the pack incomplete for this check.
  if (packIsComplete(dir)) {
    const cached = readManifest(dir);
    if (cached)
      return {
        dir,
        contentHash: hash,
        manifest: stampBuilderVersion(dir, cached, options.version),
        reused: true,
      };
  }

  // The temp directory is a sibling of the pack, so the rename that publishes
  // it never crosses a filesystem.
  mkdirSync(dirname(dir), { recursive: true });
  const temp = mkdtempSync(join(dirname(dir), `.build-${hash.slice(0, 12)}-`));
  try {
    const prefixes = options.prefixes ?? {};
    const store = await createStore({
      engine: await loadEngine(),
      // A package's `definitions/` go into the definitions graph, so the
      // schema is read from them alone and no data file can change it.
      sources: inputs.map((input) => ({
        content: input.content,
        label: input.path,
        ...(input.path.includes("/definitions/")
          ? { graph: DEFINITIONS_GRAPH }
          : {}),
      })),
      prefixes,
    });

    // Before anything else reads the store: the dump holds the sources'
    // quads and nothing a later step could add.
    writePackData(temp, store.serialize());

    // Compiled with the default options: the schema file states each of them
    // as the compile used it.
    const compiled = await compile(store);
    const sourcesHash = hashSources(inputs.map((input) => input.content));
    writeFileSync(
      join(temp, SCHEMA_FILE),
      serializeExtraction(compiled, sourcesHash),
    );

    const index = await buildIndex(store, store.prefixes, hash);
    writeFileSync(join(temp, INDEX_FILE), JSON.stringify(index));

    // Written UNCONDITIONALLY (`[]` when the packages ship none): the artifact
    // set is FIVE AND ONLY FIVE, and `packIsComplete` gates on it, so a pack
    // whose hash covers stories always holds them.
    writeFileSync(
      join(temp, STORIES_FILE),
      JSON.stringify(
        stories.map((story) => ({
          source: story.path,
          content: story.content,
        })),
      ),
    );

    const tripleCount = await countTriples(store);
    // Distinct abox subjects — the same figure `entityTotal` reports (A10),
    // so `sources status` reads it from the manifest without parsing the
    // whole index.json. Keep this in sync with `entityTotal` in entitySource.
    const entityCount = new Set(
      index.entities
        .filter((entity) => entity.box === "abox")
        .map((entity) => entity.uri ?? entity.name),
    ).size;

    const manifest: Manifest = {
      name: options.name,
      version: options.version,
      sourceRef: options.sourceRef,
      contentHash: hash,
      prefixes: { ...store.prefixes },
      createdAt: new Date().toISOString(),
      tripleCount,
      entityCount,
    };
    // Written LAST — the completeness marker for the directory.
    writeFileSync(join(temp, MANIFEST_FILE), JSON.stringify(manifest));

    // Publish atomically. A concurrent builder may have won the race — its
    // pack is content-identical, so keep it and drop ours.
    if (!packIsComplete(dir)) {
      rmSync(dir, { recursive: true, force: true });
      renameSync(temp, dir);
    }
    return { dir, contentHash: hash, manifest, reused: false };
  } finally {
    if (existsSync(temp)) rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * Refresh a REUSED pack's recorded builder version to the CLI doing the reuse.
 *
 * Without this, `sources update` could not get a project out of the state the
 * boot decision's upgrade row describes. A pack is content-addressed, so an
 * update whose sources have not moved resolves to the same hash and reuses the
 * directory untouched — manifest and all. The manifest would therefore keep
 * naming the OLD CLI as its builder, the boot would go on passing the pack over,
 * and the `pragma sources update` the notice recommends would change nothing:
 * a loop with no way out but `sources reset`.
 *
 * Only the version moves. `createdAt` and `sourceRef` describe the build that
 * produced these bytes and stay as they were — a reuse is not a new build, and
 * `sources status` reporting today's date for a pack from last month would be
 * the same kind of lie in the other direction. What the stamp claims is exactly
 * what happened: THIS CLI resolved these sources and found this pack already
 * holding what it would have built.
 *
 * Best-effort, and deliberately so: the write is a provenance refresh, not part
 * of the build, so a read-only or racing cache returns the manifest as found
 * rather than failing an update that otherwise succeeded (the user keeps the
 * notice, which is recoverable, instead of losing the update, which is worse).
 *
 * @param dir - The reused pack directory.
 * @param cached - Its manifest, as read.
 * @param version - The running CLI's version.
 * @returns The manifest as it now stands on disk.
 * @note Impure — rewrites `manifest.json` in place (temp file + atomic rename,
 *   so the completeness marker is never observed half-written).
 */
function stampBuilderVersion(
  dir: string,
  cached: Manifest,
  version: string,
): Manifest {
  // Upward only: the cache directory is shared by every project built from the
  // same sources, so an older (or dev) CLI reusing it must not make a newer
  // CLI start passing the pack over.
  if (!packIsOlderThanCli(cached.version, version)) return cached;
  const stamped: Manifest = { ...cached, version };
  try {
    const temp = join(dir, `.manifest-${process.pid}.json`);
    writeFileSync(temp, JSON.stringify(stamped));
    renameSync(temp, join(dir, MANIFEST_FILE));
    return stamped;
  } catch {
    return cached;
  }
}

/**
 * Count a store's triples (a cheap aggregate over the union graph).
 *
 * @param store - The booted store.
 * @returns The number of triples.
 * @note Impure — runs a COUNT query against the store.
 */
async function countTriples(
  store: Awaited<ReturnType<typeof createStore>>,
): Promise<number> {
  const result = (await store.query(
    "SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }" as never,
  )) as import("@canonical/ke").SelectResult;
  return Number(result.bindings.at(0)?.n ?? 0);
}
