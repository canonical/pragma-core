import { describe, expect, it } from "vitest";
import readImportEntry from "./readImportEntry.js";

describe("readImportEntry", () => {
  it.each([
    ["a string export", { exports: "./a.js" }, "./a.js"],
    [
      "the root subpath",
      { exports: { ".": "./b.js", "./x": "./x.js" } },
      "./b.js",
    ],
    [
      "nested conditions, import first",
      { exports: { ".": { types: "./t.d.ts", import: { node: "./c.js" } } } },
      "./c.js",
    ],
    ["the default condition", { exports: { default: "./d.js" } }, "./d.js"],
    ["module", { module: "./m.js", main: "./main.js" }, "./m.js"],
    ["main", { main: "./main.js" }, "./main.js"],
    ["nothing", {}, "index.js"],
    [
      "conditions naming no entry",
      { exports: { require: "./r.cjs" }, main: "./main.js" },
      "./main.js",
    ],
  ])("reads %s", (_, manifest, entry) => {
    expect(readImportEntry(manifest)).toBe(entry);
  });
});
