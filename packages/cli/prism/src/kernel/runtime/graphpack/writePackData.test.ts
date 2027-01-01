import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DATA_FILE, DATA_FILE_SHA256 } from "./types.js";
import writePackData from "./writePackData.js";

const NQUADS =
  '<https://example.com/a> <https://example.com/p> "one" <urn:test:graph> .\n';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "prism-pack-data-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("writePackData", () => {
  it("writes the text as data.nq, byte for byte", () => {
    writePackData(dir, NQUADS);

    expect(readFileSync(join(dir, DATA_FILE), "utf-8")).toBe(NQUADS);
  });

  it("writes the hex SHA-256 of the text beside it", () => {
    writePackData(dir, NQUADS);

    expect(readFileSync(join(dir, DATA_FILE_SHA256), "utf-8")).toBe(
      createHash("sha256").update(NQUADS).digest("hex"),
    );
  });

  it("writes those two files and no other", () => {
    writePackData(dir, NQUADS);

    expect(readdirSync(dir).sort()).toEqual([DATA_FILE, DATA_FILE_SHA256]);
  });

  it("replaces the files of an earlier write", () => {
    writePackData(dir, NQUADS);
    writePackData(dir, "");

    expect(readFileSync(join(dir, DATA_FILE), "utf-8")).toBe("");
    expect(readFileSync(join(dir, DATA_FILE_SHA256), "utf-8")).toBe(
      createHash("sha256").update("").digest("hex"),
    );
  });
});
