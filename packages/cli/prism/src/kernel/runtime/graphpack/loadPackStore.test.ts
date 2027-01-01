import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Store } from "@canonical/ke";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import loadPackStore from "./loadPackStore.js";
import { DATA_FILE, DATA_FILE_SHA256, type Manifest } from "./types.js";
import writePackData from "./writePackData.js";

// The engine, with a switch that makes it fail whatever it is given, and one
// that keeps it from loading.
const engine = vi.hoisted(() => ({ broken: false, missing: false }));

vi.mock("@canonical/ke", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@canonical/ke")>();
  return {
    ...actual,
    createStore: (config: Parameters<typeof actual.createStore>[0]) =>
      engine.broken
        ? Promise.reject(new Error("the engine cannot load"))
        : actual.createStore(config),
  };
});

vi.mock("@canonical/ke/node", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@canonical/ke/node")>();
  return {
    ...actual,
    loadEngine: () =>
      engine.missing
        ? Promise.reject(new Error("the engine is not installed"))
        : actual.loadEngine(),
  };
});

const PREFIXES = { ex: "https://example.com/" };

const NQUADS =
  '<https://example.com/a> <https://example.com/p> "one" <urn:test:graph> .\n' +
  '<https://example.com/b> <https://example.com/p> "two" .\n';

// An IRI that is not absolute: a store holds it, a strict parse refuses it
// (oxigraph 0.5.6).
const UNCHECKED =
  '<https://example.com/a> <https://example.com/p> "one" .\n' +
  '<https://example.com/b> <not-absolute> "unchecked" .\n';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "prism-pack-data-"));
});

afterEach(() => {
  engine.broken = false;
  engine.missing = false;
  rmSync(dir, { recursive: true, force: true });
});

/** The directory's files and their bytes, to compare before and after. */
const snapshot = () =>
  readdirSync(dir)
    .sort()
    .map((file) => [file, readFileSync(join(dir, file), "base64")]);

/** A manifest that states `prefixes` and nothing the loader reads besides. */
const manifest = (extra: Partial<Manifest> = {}): Manifest => ({
  name: "test-pack",
  version: "0.0.0",
  sourceRef: "test:inline",
  contentHash: "0".repeat(64),
  prefixes: PREFIXES,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

/** Load the directory's store, and fail the test when it is refused. */
async function loadStore(): Promise<Store> {
  const loaded = await loadPackStore(dir, manifest());
  if ("refused" in loaded) throw new Error(loaded.refused);
  return loaded.store;
}

describe("loadPackStore", () => {
  it("makes a store that holds the quads of data.nq in their graphs", async () => {
    writePackData(dir, NQUADS);

    const store = await loadStore();

    expect(store.size).toBe(2);
    const named = await store.query(
      'ASK { GRAPH <urn:test:graph> { ex:a ex:p "one" } }' as never,
    );
    expect(named).toEqual({ type: "ask", result: true });
  });

  it("gives the store the prefixes of the manifest", async () => {
    writePackData(dir, NQUADS);

    const store = await loadStore();

    expect(store.prefixes).toEqual(PREFIXES);
  });

  it("leaves a directory whose data it loads as it found it", async () => {
    writePackData(dir, NQUADS);
    const before = snapshot();

    await loadStore();

    expect(snapshot()).toEqual(before);
  });

  it("loads data with no checksum file beside it", async () => {
    writePackData(dir, NQUADS);
    rmSync(join(dir, DATA_FILE_SHA256));

    const store = await loadStore();

    expect(store.size).toBe(2);
    expect(existsSync(join(dir, DATA_FILE_SHA256))).toBe(false);
  });

  it("loads a term a strict parse refuses when the checksum matches", async () => {
    writePackData(dir, UNCHECKED);

    const store = await loadStore();

    expect(store.size).toBe(2);
  });

  it("refuses and discards a term a strict parse refuses when the checksum does not match", async () => {
    writePackData(dir, UNCHECKED);
    writeFileSync(join(dir, DATA_FILE_SHA256), "0".repeat(64));

    const loaded = await loadPackStore(dir, manifest());

    expect(loaded).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache.`,
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("refuses a directory with no data.nq, and removes a checksum left there", async () => {
    writeFileSync(join(dir, DATA_FILE_SHA256), "0".repeat(64));

    const loaded = await loadPackStore(dir, manifest());

    expect(loaded).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache.`,
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("refuses and discards data that is not n-quads when its checksum is stale or absent", async () => {
    for (const checksum of ["0".repeat(64), undefined]) {
      writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");
      if (checksum !== undefined) {
        writeFileSync(join(dir, DATA_FILE_SHA256), checksum);
      }

      const loaded = await loadPackStore(dir, manifest());

      expect(loaded).toEqual({
        refused: `The pack at ${dir} has a corrupt data cache.`,
      });
      expect(readdirSync(dir)).toEqual([]);
    }
  });

  it("trusts data whose checksum file ends with a line break", async () => {
    writePackData(dir, UNCHECKED);
    const checksum = readFileSync(join(dir, DATA_FILE_SHA256), "utf-8");
    writeFileSync(join(dir, DATA_FILE_SHA256), `${checksum}\n`);

    const store = await loadStore();

    expect(store.size).toBe(2);
  });

  it("refuses and discards data that matches its checksum and is not n-quads", async () => {
    writePackData(dir, "NOT VALID NQUADS <<<>>>");

    const loaded = await loadPackStore(dir, manifest());

    expect(loaded).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache.`,
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("rejects with the engine's error, and keeps the files, when the engine cannot make any store", async () => {
    for (const checksum of [undefined, "0".repeat(64)]) {
      writePackData(dir, NQUADS);
      if (checksum !== undefined) {
        writeFileSync(join(dir, DATA_FILE_SHA256), checksum);
      }
      const before = snapshot();
      engine.broken = true;

      await expect(loadPackStore(dir, manifest())).rejects.toThrow(
        "the engine cannot load",
      );

      expect(snapshot()).toEqual(before);
    }
  });

  it("rejects with the engine's error, and keeps the files, when the engine cannot load", async () => {
    // Data at fault too: an engine that did not load has not refused it.
    writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");
    const before = snapshot();
    engine.missing = true;

    await expect(loadPackStore(dir, manifest())).rejects.toThrow(
      "the engine is not installed",
    );

    expect(snapshot()).toEqual(before);
  });

  it("keeps data published while it was refusing the data it read", async () => {
    writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");

    const loading = loadPackStore(dir, manifest());
    writePackData(dir, NQUADS);
    const published = snapshot();

    expect(await loading).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache.`,
    });
    expect(snapshot()).toEqual(published);
  });

  it("keeps data published while it was counting the triples of the data it read", async () => {
    writePackData(dir, `${NQUADS.split("\n")[0]}\n`);

    const loading = loadPackStore(dir, manifest({ tripleCount: 2 }));
    writePackData(dir, NQUADS);
    const published = snapshot();

    expect(await loading).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache (expected at least 2 triples, loaded 1).`,
    });
    expect(snapshot()).toEqual(published);
  });

  it("rejects with the read error, and removes nothing, when data.nq cannot be read", async () => {
    // A directory under the data file's name: it exists and is not readable.
    mkdirSync(join(dir, DATA_FILE));
    writeFileSync(join(dir, DATA_FILE_SHA256), "0".repeat(64));

    await expect(loadPackStore(dir, manifest())).rejects.toMatchObject({
      code: "EISDIR",
    });

    expect(readdirSync(dir).sort()).toEqual([DATA_FILE, DATA_FILE_SHA256]);
  });

  it("refuses and discards data that holds fewer triples than the manifest records", async () => {
    writePackData(dir, NQUADS);
    // The first statement only, under the checksum of the whole text.
    writeFileSync(join(dir, DATA_FILE), `${NQUADS.split("\n")[0]}\n`);

    const loaded = await loadPackStore(dir, manifest({ tripleCount: 2 }));

    expect(loaded).toEqual({
      refused: `The pack at ${dir} has a corrupt data cache (expected at least 2 triples, loaded 1).`,
    });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("loads data that holds as many triples as the manifest records, or more", async () => {
    writePackData(dir, NQUADS);

    for (const tripleCount of [2, 1]) {
      const loaded = await loadPackStore(dir, manifest({ tripleCount }));

      expect("store" in loaded && loaded.store.size).toBe(2);
    }
  });
});
