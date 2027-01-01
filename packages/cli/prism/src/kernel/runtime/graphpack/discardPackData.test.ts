import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import discardPackData from "./discardPackData.js";
import { DATA_FILE, DATA_FILE_SHA256, MANIFEST_FILE } from "./types.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "prism-pack-data-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("discardPackData", () => {
  it("removes the data file and its checksum, and nothing else", () => {
    writeFileSync(join(dir, DATA_FILE), "data");
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");
    writeFileSync(join(dir, MANIFEST_FILE), "{}");

    discardPackData(dir);

    expect(readdirSync(dir)).toEqual([MANIFEST_FILE]);
  });

  it("removes a checksum left without its data file", () => {
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");

    discardPackData(dir);

    expect(readdirSync(dir)).toEqual([]);
  });

  it("removes both files when the data file still holds the refused text", () => {
    writeFileSync(join(dir, DATA_FILE), "refused");
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");

    discardPackData(dir, "refused");

    expect(readdirSync(dir)).toEqual([]);
  });

  it("leaves both files when the data file holds other text than was refused", () => {
    writeFileSync(join(dir, DATA_FILE), "published since");
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");

    discardPackData(dir, "refused");

    expect(readdirSync(dir).sort()).toEqual([DATA_FILE, DATA_FILE_SHA256]);
  });

  it("leaves a checksum whose data file is gone when text was refused", () => {
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");

    discardPackData(dir, "refused");

    expect(readdirSync(dir)).toEqual([DATA_FILE_SHA256]);
  });

  it("does nothing in a directory that holds neither file, or does not exist", () => {
    expect(() => discardPackData(dir)).not.toThrow();
    expect(() => discardPackData(join(dir, "absent"))).not.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("leaves what it cannot remove, and still removes the rest", () => {
    // A directory under the data file's name: removing a file there fails.
    mkdirSync(join(dir, DATA_FILE));
    writeFileSync(join(dir, DATA_FILE_SHA256), "checksum");

    expect(() => discardPackData(dir)).not.toThrow();

    expect(existsSync(join(dir, DATA_FILE))).toBe(true);
    expect(existsSync(join(dir, DATA_FILE_SHA256))).toBe(false);
  });
});
