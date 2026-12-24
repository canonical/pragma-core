import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadEngine, readSources } from "@canonical/ke/node";
import { describe, expect, it } from "vitest";
import startWebEngine from "../testing/startWebEngine.js";
import readIds from "./readIds.js";

const IDS = join(import.meta.dirname, "ids.txt");
/** The recorded copy of a file, as sources. */
const readCopy = (file: string) =>
  readSources({ patterns: [file], cwd: import.meta.dirname });

describe("readIds, over the recorded copy of the graph", () => {
  it.each([
    ["Node", loadEngine],
    ["the web", startWebEngine],
  ])(
    "computes the ids the record holds, on the engine for %s",
    async (_platform, start) => {
      // Reading throws when the record is absent, and nothing here writes it:
      // `bun run record:ids` does.
      const recorded = readFileSync(IDS, "utf8");
      expect(
        await readIds(
          await start(),
          readCopy("idsGraph.ttl"),
          readCopy("idsShapes.ttl"),
        ),
      ).toBe(recorded);
    },
  );

  it("holds a record with a computed shape id and a result id", () => {
    const recorded = readFileSync(IDS, "utf8").split("\n");
    expect(recorded.some((id) => id.startsWith("urn:ke:shape:"))).toBe(true);
    expect(
      recorded.some((id) => id.startsWith("urn:ke:validation#result-")),
    ).toBe(true);
  });
});

const PREFIXES = `
@prefix ex: <https://example.com/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .`;

describe("readIds, over a graph whose validation cannot complete", () => {
  it("throws rather than give a record without results", async () => {
    // The shapes alone are well formed; the graph adds a shape that refers to
    // itself, which the validation of the two together refuses.
    const shapes = {
      content: `${PREFIXES}
ex:ThingShape a sh:NodeShape ; sh:targetClass ex:Thing ; sh:nodeKind sh:IRI .`,
    };
    const graph = {
      content: `${PREFIXES}
ex:Recursive a sh:NodeShape ; sh:targetClass ex:Thing ; sh:node ex:Recursive .`,
    };
    await expect(
      readIds(await loadEngine(), [graph], [shapes]),
    ).rejects.toThrow(
      /^The validation did not complete: SHACL: recursive shapes/,
    );
  });
});
