import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MINIMAL } from "../../testing/fixtures.js";
import findAnatomyFiles from "./findAnatomyFiles.js";

let dir: string;
let outside: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "anatomy-dsl-find-"));
  outside = mkdtempSync(join(tmpdir(), "anatomy-dsl-outside-"));
  writeFileSync(join(outside, "far.anatomy.yaml"), MINIMAL);
  for (const folder of ["b", "a", ".hidden", "node_modules"]) {
    mkdirSync(join(dir, folder));
  }
  writeFileSync(join(dir, "b", "two.anatomy.yml"), MINIMAL);
  writeFileSync(join(dir, "a", "one.anatomy.yaml"), MINIMAL);
  writeFileSync(join(dir, "a", "plain.yaml"), MINIMAL);
  writeFileSync(join(dir, ".hidden", "no.anatomy.yaml"), MINIMAL);
  writeFileSync(join(dir, "node_modules", "no.anatomy.yaml"), MINIMAL);
  symlinkSync(outside, join(dir, "linked"));
  symlinkSync(join(outside, "far.anatomy.yaml"), join(dir, "far.anatomy.yaml"));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe("findAnatomyFiles", () => {
  it("finds anatomy files in name order, skipping hidden folders, node_modules and links", async () => {
    expect(await findAnatomyFiles(".", dir)).toEqual([
      join("a", "one.anatomy.yaml"),
      join("b", "two.anatomy.yml"),
    ]);
  });

  it("spells each file from the folder as given", async () => {
    expect(await findAnatomyFiles(dir, "/")).toEqual([
      join(dir, "a", "one.anatomy.yaml"),
      join(dir, "b", "two.anatomy.yml"),
    ]);
  });
});
