import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as surface from "../../index.js";
import * as nodeSurface from "../../node/index.js";
import * as webSurface from "../../web/index.js";

// The package's runtime surface, pinned: a name or an entry point added to
// or taken from the package fails here until the lists below say so, which
// makes a change of the public contract a line a reviewer reads. Type
// exports have no runtime name; the type-check of every package that
// imports them holds those.

describe("the package surface", () => {
  it("exports exactly these runtime names from its main entry", () => {
    expect(Object.keys(surface).sort()).toEqual([
      "DEFINITIONS_GRAPH",
      "VALIDATION_GRAPH",
      "createNamespace",
      "createStore",
      "describeValidationResult",
      "escapeSparqlURI",
      "escapeSparqlValue",
      "markAsURI",
      "sparql",
      "validateIri",
    ]);
  });

  it("exports exactly these runtime names from its Node entry", () => {
    expect(Object.keys(nodeSurface).sort()).toEqual([
      "loadEngine",
      "readSources",
    ]);
  });

  it("exports exactly these runtime names from its web entry", () => {
    expect(Object.keys(webSurface).sort()).toEqual(["startEngine"]);
  });

  it("has exactly these entry points", () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../package.json"), "utf-8"),
    ) as { exports: Record<string, unknown> };

    expect(Object.keys(manifest.exports)).toEqual([
      ".",
      "./http",
      "./node",
      "./testing",
      "./web",
    ]);
  });
});
