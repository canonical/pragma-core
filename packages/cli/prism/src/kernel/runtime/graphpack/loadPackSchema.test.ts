import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { compile, serializeExtraction } from "@canonical/ke-graphql";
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
  writeFileSync(join(dir, SCHEMA_FILE), serializeExtraction(extraction, "0"));
}

describe("loadPackSchema", () => {
  it("compiles the schema of a pack, with the validation report", async () => {
    await writeSchema();

    const { schema } = loadPackSchema(dir);

    expect(schema.getType("Component")).toBeDefined();
    expect(schema.getQueryType()?.getFields()).toHaveProperty("validation");
  });

  it("leaves the validation report out when it is told to", async () => {
    await writeSchema();

    const { schema } = loadPackSchema(dir, { validationReport: false });

    expect(schema.getType("Component")).toBeDefined();
    expect(schema.getQueryType()?.getFields()).not.toHaveProperty("validation");
  });
});
