import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import {
  ARTIFACT_VERSION,
  type CompilerResult,
  compile,
  serializeExtraction,
} from "@canonical/ke-graphql";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import loadPackSchema from "./loadPackSchema.js";
import { SCHEMA_FILE } from "./types.js";

const TTL = `
@prefix ex:   <https://example.com/> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
ex:Component a owl:Class ; rdfs:label "Component" .
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "prism-pack-schema-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Write the schema file a build of {@link TTL} writes. */
async function writeSchema(): Promise<void> {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: TTL }],
    prefixes: { ex: "https://example.com/" },
  });
  const { extraction } = await compile(store);
  writeFileSync(
    join(dir, SCHEMA_FILE),
    serializeExtraction(extraction, "0", {}),
  );
}

/** Replace fields of the written schema file. */
function rewriteSchema(fields: object): void {
  const path = join(dir, SCHEMA_FILE);
  writeFileSync(
    path,
    JSON.stringify({ ...JSON.parse(readFileSync(path, "utf-8")), ...fields }),
  );
}

/** Load the directory's schema, and fail the test when it is refused. */
function loadSchema(
  options?: Parameters<typeof loadPackSchema>[1],
): CompilerResult["schema"] {
  const loaded = loadPackSchema(dir, options);
  if ("refused" in loaded) throw new Error(loaded.refused);
  return loaded.compiled.schema;
}

describe("loadPackSchema", () => {
  it("compiles the schema of a pack, with the validation report", async () => {
    await writeSchema();

    const schema = loadSchema();

    expect(schema.getType("Component")).toBeDefined();
    expect(schema.getQueryType()?.getFields()).toHaveProperty("validation");
  });

  it("leaves the validation report out when it is told to", async () => {
    await writeSchema();

    const schema = loadSchema({ validationReport: false });

    expect(schema.getType("Component")).toBeDefined();
    expect(schema.getQueryType()?.getFields()).not.toHaveProperty("validation");
  });

  it.each([
    ["an earlier", ARTIFACT_VERSION - 1],
    ["a later", ARTIFACT_VERSION + 1],
  ])(
    "refuses an extraction of %s format, naming the pack and both formats",
    async (_, version) => {
      await writeSchema();
      rewriteSchema({ version });

      const loaded = loadPackSchema(dir);

      expect(loaded).toEqual({ refused: expect.stringContaining(dir) });
      expect(loaded).toEqual({
        refused: expect.stringMatching(
          new RegExp(`version ${version} .*expected ${ARTIFACT_VERSION}\\b`),
        ),
      });
    },
  );

  it("throws when an extraction of the engine's own format does not compile", async () => {
    await writeSchema();
    rewriteSchema({ classes: null });

    expect(() => loadPackSchema(dir)).toThrow(TypeError);
  });
});
