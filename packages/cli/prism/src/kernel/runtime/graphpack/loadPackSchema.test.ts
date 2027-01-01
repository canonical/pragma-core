import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore, type Store } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import {
  ARTIFACT_VERSION,
  type CompilerResult,
  compile,
  executeLocal,
  type SchemaOptions,
  type SerializedExtraction,
  serializeExtraction,
} from "@canonical/ke-graphql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import loadPackSchema from "./loadPackSchema.js";
import { SCHEMA_FILE } from "./types.js";

const TTL = `
@prefix ex:   <https://example.com/> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
ex:Component a owl:Class ; rdfs:label "Component" .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Component ; rdfs:range xsd:string .
ex:button a ex:Component ; ex:name "Button" .
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "prism-pack-schema-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/**
 * Write the schema file a build of {@link TTL} writes.
 *
 * @returns The store the schema was compiled from.
 */
async function writeSchema(): Promise<Store> {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: TTL }],
    prefixes: { ex: "https://example.com/" },
  });
  writeFileSync(
    join(dir, SCHEMA_FILE),
    serializeExtraction(await compile(store), "0"),
  );
  return store;
}

/** Replace fields of the written schema file. */
function rewriteSchema(fields: object): void {
  const path = join(dir, SCHEMA_FILE);
  writeFileSync(
    path,
    JSON.stringify({ ...JSON.parse(readFileSync(path, "utf-8")), ...fields }),
  );
}

/** Replace schema options the written schema file states, and keep the others. */
function rewriteOptions(options: SchemaOptions): void {
  const path = join(dir, SCHEMA_FILE);
  const artifact: SerializedExtraction = JSON.parse(
    readFileSync(path, "utf-8"),
  );
  rewriteSchema({ options: { ...artifact.options, ...options } });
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

  it("compiles the schema with the options the pack states", async () => {
    await writeSchema();
    rewriteOptions({ validationReport: false });

    const schema = loadSchema();

    expect(schema.getType("Component")).toBeDefined();
    expect(schema.getQueryType()?.getFields()).not.toHaveProperty("validation");
  });

  it("keeps the option the pack states when the one it is given is undefined", async () => {
    await writeSchema();
    rewriteOptions({ validationReport: false });

    const schema = loadSchema({ validationReport: undefined });

    expect(schema.getQueryType()?.getFields()).not.toHaveProperty("validation");
  });

  it("replaces an option the pack states with the one it is given", async () => {
    await writeSchema();
    rewriteOptions({ validationReport: false });

    const schema = loadSchema({ validationReport: true });

    expect(schema.getQueryType()?.getFields()).toHaveProperty("validation");
  });

  it("shares what one context has read with the next context of the same store", async () => {
    const store = await writeSchema();
    const loaded = loadPackSchema(dir);
    if ("refused" in loaded) throw new Error(loaded.refused);
    const { schema, createContext } = loaded.compiled;
    // A store is frozen: the reads go through a copy that counts its queries.
    const query = vi.fn(store.query.bind(store));
    const counted: Store = { ...store, query: query as Store["query"] };
    const read = async () => {
      query.mockClear();
      const result = await executeLocal({
        schema,
        source: '{ component(uri: "ex:button") { name } }',
        contextValue: createContext(counted),
      });
      expect(result).toEqual({ data: { component: { name: "Button" } } });
      return query.mock.calls.length;
    };

    expect(await read()).toBeGreaterThan(0);
    expect(await read()).toBe(0);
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
