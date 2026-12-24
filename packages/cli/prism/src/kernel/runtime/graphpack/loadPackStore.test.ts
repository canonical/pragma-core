import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import loadPackStore from "./loadPackStore.js";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";
import writePackData from "./writePackData.js";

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
  rmSync(dir, { recursive: true, force: true });
});

/** The directory's files and their bytes, to compare before and after. */
const snapshot = () =>
  readdirSync(dir)
    .sort()
    .map((file) => [file, readFileSync(join(dir, file), "base64")]);

describe("loadPackStore", () => {
  it("makes a store that holds the quads of data.nq in their graphs", async () => {
    writePackData(dir, NQUADS);

    const store = await loadPackStore(dir, PREFIXES);

    expect(store.size).toBe(2);
    const named = await store.query(
      'ASK { GRAPH <urn:test:graph> { ex:a ex:p "one" } }' as never,
    );
    expect(named).toEqual({ type: "ask", result: true });
  });

  it("gives the store the prefixes it is handed", async () => {
    writePackData(dir, NQUADS);

    const store = await loadPackStore(dir, PREFIXES);

    expect(store.prefixes).toEqual(PREFIXES);
  });

  it("leaves the directory as it found it", async () => {
    writePackData(dir, NQUADS);
    const before = snapshot();

    await loadPackStore(dir, PREFIXES);

    expect(snapshot()).toEqual(before);
  });

  it("loads data with no checksum file beside it", async () => {
    writePackData(dir, NQUADS);
    rmSync(join(dir, DATA_FILE_SHA256));

    const store = await loadPackStore(dir, PREFIXES);

    expect(store.size).toBe(2);
  });

  it("loads a term a strict parse refuses when the checksum matches", async () => {
    writePackData(dir, UNCHECKED);

    const store = await loadPackStore(dir, PREFIXES);

    expect(store.size).toBe(2);
  });

  it("rejects a term a strict parse refuses when the checksum does not match", async () => {
    writePackData(dir, UNCHECKED);
    writeFileSync(join(dir, DATA_FILE_SHA256), "0".repeat(64));

    await expect(loadPackStore(dir, PREFIXES)).rejects.toThrow();
  });

  it("rejects when data.nq is missing", async () => {
    await expect(loadPackStore(dir, PREFIXES)).rejects.toThrow(/ENOENT/);
  });

  it("rejects data that is not n-quads", async () => {
    writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");

    await expect(loadPackStore(dir, PREFIXES)).rejects.toThrow(
      /the dump cannot be loaded/,
    );
  });
});
