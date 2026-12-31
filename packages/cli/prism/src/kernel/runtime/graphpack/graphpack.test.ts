import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createStore, DEFINITIONS_GRAPH } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { ARTIFACT_VERSION, executeLocal } from "@canonical/ke-graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import copyPackAsOlderFormat from "../../../testing/helpers/copyPackAsOlderFormat.js";
import { packDir, packsCacheDir } from "../paths.js";
import { buildPack } from "./build.js";
import { embeddedManifest, materializeEmbeddedPack } from "./embedded.js";
import { contentHash } from "./hash.js";
import { packIsComplete, validateManifest } from "./manifest.js";
import { readPack } from "./read.js";
import { manifestSchema } from "./schemas.js";
import { activeStories } from "./stories.js";
import type { PackIndex } from "./types.js";
import {
  DATA_FILE,
  DATA_FILE_SHA256,
  INDEX_FILE,
  MANIFEST_FILE,
  PACK_INDEX_VERSION,
  SCHEMA_FILE,
  STORIES_FILE,
} from "./types.js";
import writePackData from "./writePackData.js";

const PREFIXES = {
  ex: "https://pragma.canonical.com/sample#",
  owl: "http://www.w3.org/2002/07/owl#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};

const TTL = `
@prefix ex:   <https://pragma.canonical.com/sample#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
ex:Component a owl:Class ; rdfs:label "Component" .
ex:componentName a owl:DatatypeProperty ; rdfs:domain ex:Component ; rdfs:range xsd:string .
ex:Button a ex:Component ; rdfs:label "Button" ; ex:componentName "Button" .
ex:Card a ex:Component ; rdfs:label "Card" ; ex:componentName "Card" .
`;

const build = (
  inputs: { path: string; content: string }[],
  stories?: { path: string; content: string }[],
) =>
  buildPack(inputs, {
    name: "test-pack",
    version: "0.0.0",
    sourceRef: "test:inline",
    prefixes: PREFIXES,
    ...(stories === undefined ? {} : { stories }),
  });

let savedCacheHome: string | undefined;
let cacheHome: string;

beforeAll(() => {
  savedCacheHome = process.env.XDG_CACHE_HOME;
  cacheHome = mkdtempSync(join(tmpdir(), "pragma-graphpack-"));
  process.env.XDG_CACHE_HOME = cacheHome;
});

afterAll(() => {
  process.env.XDG_CACHE_HOME = savedCacheHome;
  rmSync(cacheHome, { recursive: true, force: true });
});

describe("graphpack round-trip (PROTECTED)", () => {
  it("builds the five artifact files and reuses a cached pack", async () => {
    const result = await build([{ path: "a.ttl", content: TTL }]);
    expect(result.reused).toBe(false);
    for (const file of [
      DATA_FILE,
      SCHEMA_FILE,
      INDEX_FILE,
      STORIES_FILE,
      MANIFEST_FILE,
    ]) {
      expect(existsSync(join(result.dir, file))).toBe(true);
    }
    // Written even when the packages ship none — an OPTIONAL artifact would put
    // the same condition in all three modules that name the set, which is how a
    // pack ends up claiming stories its directory does not hold.
    expect(readFileSync(join(result.dir, STORIES_FILE), "utf-8")).toBe("[]");

    // A second build over identical inputs is a pure cache hit — no rebuild.
    const again = await build([{ path: "a.ttl", content: TTL }]);
    expect(again.reused).toBe(true);
    expect(again.contentHash).toBe(result.contentHash);
  });

  it("boots the pack: SPARQL data + an executable schema + the entity index", async () => {
    const { dir } = await build([{ path: "a.ttl", content: TTL }]);
    const session = await readPack(dir);
    const count = await session.store.query(
      "SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }" as never,
    );
    expect(count.type).toBe("select");
    if (count.type !== "select") {
      throw new Error("expected a select result");
    }
    expect(Number(count.bindings[0]?.n)).toBeGreaterThan(0);

    // compileFromExtraction produced a working schema.
    expect(session.schema.getType("Component")).toBeDefined();

    // A GraphQL query resolves ABox data through the booted store.
    const gql = await executeLocal({
      schema: session.schema,
      source: "{ __schema { queryType { name } } }",
      contextValue: session.createContext(session.store),
    });
    expect((gql as { errors?: unknown[] }).errors).toBeUndefined();

    // The index carries the FROZEN { name, type } minimum.
    const names = session.index.entities.map((e) => e.name);
    expect(names).toContain("ex:Button");
    expect(names).toContain("ex:Component");
    const button = session.index.entities.find((e) => e.name === "ex:Button");
    expect(button?.type).toBe("ex:Component");
    expect(button?.box).toBe("abox");
    const component = session.index.entities.find(
      (e) => e.name === "ex:Component",
    );
    expect(component?.type).toBe("owl:Class");
    expect(component?.box).toBe("tbox");
  });

  it("compiles the pack's schema with the default options, and states each of them", async () => {
    const { dir } = await build([{ path: "a.ttl", content: TTL }]);

    const artifact = JSON.parse(readFileSync(join(dir, SCHEMA_FILE), "utf-8"));
    expect(artifact.options).toEqual({
      mappings: {},
      relay: true,
      incremental: false,
      nonNullOverrides: {},
      mode: "annotated",
      prefixing: "none",
      validationReport: true,
      provider: "unknown",
      revision: "0",
      standardVocabFields: {},
    });
    expect(artifact.extensionDefinitions).toEqual({});

    // An option that takes a field out of the schema would take it from
    // every session of the pack.
    const { schema } = await readPack(dir);
    expect(schema.getQueryType()?.getFields()).toHaveProperty("validation");
  });
});

describe("the committed embedded pack (PROTECTED)", () => {
  it("materializes exactly the files buildPack produces", async () => {
    // The artifact set is named once, in types.ts, but THREE modules must obey
    // it: buildPack writes them, packIsComplete gates on them, and
    // materializeEmbeddedPack writes them back out. A SIXTH artifact added to
    // only some of those yields a pack whose content hash claims more than its
    // directory holds — which the next build then reuses, silently dropping the
    // difference. Comparing the two directories catches that on the day it lands.
    const built = await build([{ path: "a.ttl", content: TTL }]);
    expect(readdirSync(await materializeEmbeddedPack()).sort()).toEqual(
      readdirSync(built.dir).sort(),
    );
    // 60s, not the 5s default. This test does real work twice: it BUILDS a
    // pack from source, and it materialises the embedded one — which on a cold
    // cache takes the miss branch and imports the multi-megabyte payload. Both
    // costs grow with the pack, and the pack grows whenever a source is added.
    // A default that a pack size can outgrow turns a real assertion into an
    // intermittent one.
  }, 60_000);

  it("is self-consistent: complete, content-addressed, and non-empty", async () => {
    // No network, so CI runs it: the committed strings really do materialize a
    // bootable pack whose parts agree with each other.
    const dir = await materializeEmbeddedPack();
    const manifest = embeddedManifest();
    expect(packIsComplete(dir)).toBe(true);
    expect(basename(dir)).toBe(manifest.contentHash);
    const index = JSON.parse(
      readFileSync(join(dir, INDEX_FILE), "utf-8"),
    ) as PackIndex;
    expect(index.contentHash).toBe(manifest.contentHash);
    expect(manifest.tripleCount ?? 0).toBeGreaterThan(0);
    expect(manifest.entityCount ?? 0).toBeGreaterThan(0);

    // EXACT, not "> 0", and it earns its keep twice.
    //
    // The manifest and the n-quads now live in SEPARATE generated modules, so
    // a partial regeneration or a one-file `git add` can leave them describing
    // different packs — a skew that could not exist while they shared a
    // module. `read.ts` tolerates a superset deliberately, so it would serve
    // the skew rather than refuse it.
    //
    // It also pins the equivalence `read.ts` depends on but cannot state:
    // `store.size` (quads) against a `tripleCount` that `build.ts` computes
    // with `SELECT (COUNT(*))` over the union graph. They agree on oxigraph
    // 0.5.6; oxigraph is pinned by caret, so this is where a future version
    // that deduplicates the union would be caught.
    const session = await readPack(dir);
    expect(session.store.size).toBe(manifest.tripleCount);
  });
});

describe("graphpack carried stories (PROTECTED)", () => {
  const STORY = {
    path: "pkg/stories/recipe.json",
    content: '{"noun":"recipe"}',
  };

  it("hashes stories as sources and round-trips them byte-for-byte", async () => {
    const inputs = [{ path: "a.ttl", content: TTL }];
    const without = await build(inputs);
    const withStory = await build(inputs, [STORY]);

    // A story-only edit is a NEW pack: the same RDF with a story attached must
    // not reuse the pack built without it.
    expect(withStory.contentHash).not.toBe(without.contentHash);
    expect(
      JSON.parse(readFileSync(join(withStory.dir, STORIES_FILE), "utf-8")),
    ).toEqual([{ source: STORY.path, content: STORY.content }]);

    // …and rebuilding with the same story is a pure cache hit.
    expect((await build(inputs, [STORY])).reused).toBe(true);
  });

  it("a pack directory missing stories.json is incomplete", async () => {
    // The migration path: a pack built by the previous kernel has four files,
    // so it is refused (→ `pragma sources update`) rather than reused as if it
    // carried the stories its hash covers.
    const { dir } = await build([{ path: "a.ttl", content: TTL }]);
    expect(packIsComplete(dir)).toBe(true);
    rmSync(join(dir, STORIES_FILE));
    expect(packIsComplete(dir)).toBe(false);
  });

  it("a non-array stories.json is incomplete, and rebuilds instead of silently losing nouns", async () => {
    // Size alone let a non-empty but non-ARRAY `stories.json` pass, so
    // `buildPack` reused the directory and every package-declared noun vanished
    // while `sources update` reported success. The shape gate turns that into an
    // ordinary torn pack: refused, then rebuilt.
    const inputs = [{ path: "a.ttl", content: TTL }];
    const { dir } = await build(inputs, [STORY]);
    expect(packIsComplete(dir)).toBe(true);

    for (const corrupt of [
      '{"noun":"recipe"}',
      '"a string"',
      "null",
      "7",
      "{",
    ]) {
      writeFileSync(join(dir, STORIES_FILE), corrupt);
      expect(packIsComplete(dir), corrupt).toBe(false);
    }

    // …and the rebuild is a REBUILD, not a reuse of the corrupt directory: the
    // stories come back, so the nouns come back.
    const rebuilt = await build(inputs, [STORY]);
    expect(rebuilt.reused).toBe(false);
    expect(packIsComplete(rebuilt.dir)).toBe(true);
    expect(
      JSON.parse(readFileSync(join(rebuilt.dir, STORIES_FILE), "utf-8")),
    ).toEqual([{ source: STORY.path, content: STORY.content }]);
  });

  it("an EMPTY stories array stays complete — it is the ordinary no-stories pack", async () => {
    // The gate is shape, not emptiness: `[]` is what a pack with no package
    // stories legitimately carries, and refusing it would refuse most packs.
    const { dir } = await build([{ path: "a.ttl", content: TTL }]);
    expect(readFileSync(join(dir, STORIES_FILE), "utf-8")).toBe("[]");
    expect(packIsComplete(dir)).toBe(true);
  });

  it("reads only records shaped { source, content } from a pack directory", async () => {
    // `stories.json` lives in a user-writable cache. An element that is not a
    // record used to be cast straight through and reported as
    // `Ignored story undefined: …` — a diagnostic naming no file, repeated on
    // every command. Records are checked, so a corrupt entry simply is not one.
    const { dir } = await build([{ path: "a.ttl", content: TTL }], [STORY]);
    writeFileSync(
      join(dir, STORIES_FILE),
      JSON.stringify([
        1,
        null,
        { source: "x" },
        { source: 1, content: 2 },
        {
          source: STORY.path,
          content: STORY.content,
        },
      ]),
    );
    expect(activeStories({ kind: "pack", dir, contentHash: "z" })).toEqual([
      { source: STORY.path, content: STORY.content },
    ]);
  });
});

describe("graphpack hash stability (PROTECTED)", () => {
  it("is order-independent and content-sensitive", async () => {
    const a = { path: "a.ttl", content: "ex:one a ex:X ." };
    const b = { path: "b.ttl", content: "ex:two a ex:Y ." };
    const forward = await contentHash([a, b]);
    const reversed = await contentHash([b, a]);
    expect(forward).toBe(reversed);

    const changed = await contentHash([
      { ...a, content: "ex:one a ex:Z ." },
      b,
    ]);
    expect(changed).not.toBe(forward);
  });

  it("the built manifest's contentHash names its cache directory", async () => {
    const result = await build([{ path: "a.ttl", content: TTL }]);
    const manifest = JSON.parse(
      readFileSync(join(result.dir, MANIFEST_FILE), "utf-8"),
    );
    expect(manifest.contentHash).toBe(result.contentHash);
    expect(result.dir.endsWith(result.contentHash)).toBe(true);
  });
});

describe("graphpack manifest — persisted counts (A9/A10)", () => {
  it("records tripleCount and a distinct-abox entityCount", async () => {
    const { dir } = await build([{ path: "a.ttl", content: TTL }]);
    const manifest = JSON.parse(
      readFileSync(join(dir, MANIFEST_FILE), "utf-8"),
    ) as { tripleCount?: number; entityCount?: number };
    expect(typeof manifest.tripleCount).toBe("number");
    expect(manifest.tripleCount ?? 0).toBeGreaterThan(0);
    // TTL declares two individuals (ex:Button, ex:Card) → two abox subjects.
    expect(manifest.entityCount).toBe(2);
  });
});

describe("the manifest hand validator agrees with the schema (PROTECTED)", () => {
  // `readManifest` is on the storeless fast path, so it validates structurally
  // instead of importing zod. `manifestSchema` stays the executable spec: this
  // pins the two to accept EXACTLY the same payloads, in both directions, so a
  // rule changed in one and not the other fails here rather than at a read.
  const VALID = {
    name: "pack",
    version: "1.0.0",
    sourceRef: "git+https://example.invalid#main",
    contentHash: "abc123",
    prefixes: { ex: "https://example.invalid#" },
    createdAt: "2026-01-01T00:00:00.000Z",
  };

  const cases: Array<[string, unknown]> = [
    ["the minimal valid manifest", VALID],
    ["with both optional counts", { ...VALID, tripleCount: 3, entityCount: 2 }],
    ["with only tripleCount", { ...VALID, tripleCount: 0 }],
    ["with only entityCount", { ...VALID, entityCount: 0 }],
    ["with empty prefixes", { ...VALID, prefixes: {} }],
    ["with an unknown key", { ...VALID, extra: "ignored" }],
    ["a missing required field", { ...VALID, name: undefined }],
    ["a required field of the wrong type", { ...VALID, version: 2 }],
    ["a non-string sourceRef", { ...VALID, sourceRef: null }],
    ["a non-string contentHash", { ...VALID, contentHash: 7 }],
    ["a non-string createdAt", { ...VALID, createdAt: 0 }],
    ["prefixes as an array", { ...VALID, prefixes: [] }],
    ["prefixes holding a non-string", { ...VALID, prefixes: { ex: 1 } }],
    ["prefixes as null", { ...VALID, prefixes: null }],
    ["a non-number tripleCount", { ...VALID, tripleCount: "3" }],
    ["a non-number entityCount", { ...VALID, entityCount: "2" }],
    ["a JSON array", [VALID]],
    ["a JSON string", "manifest"],
    ["null", null],
    ["a number", 4],
  ];

  for (const [label, payload] of cases) {
    it(`accepts/rejects ${label} exactly as manifestSchema does`, () => {
      const bySchema = manifestSchema.safeParse(payload);
      const byHand = validateManifest(payload);
      expect(byHand !== undefined, label).toBe(bySchema.success);
      // Agreement on the VALUE too, which is where strip semantics live: an
      // unknown key must be dropped by both, not carried by one.
      if (bySchema.success) expect(byHand).toEqual(bySchema.data);
    });
  }
});

describe("graphpack read — truncated data cache", () => {
  it("a truncated-but-non-empty data.nq surfaces STORE_UNAVAILABLE and is discarded, and the next build replaces the pack", async () => {
    // A UNIQUE graph so corrupting its cache never poisons the shared TTL pack.
    const uniqueTtl = `${TTL}\nex:Truncated a ex:Component ; rdfs:label "Truncated" .\n`;
    const inputs = [{ path: "trunc.ttl", content: uniqueTtl }];
    const { dir, manifest } = await build(inputs);
    const dataPath = join(dir, DATA_FILE);
    const lines = readFileSync(dataPath, "utf-8")
      .split("\n")
      .filter((line) => line.trim() !== "");
    expect(lines.length).toBeGreaterThan(1);
    // Drop the last statement: the dump is now a PARTIAL graph — still
    // non-empty (so it passes the size>0 completeness gate) but fewer triples
    // than the manifest recorded, which the boot cross-check must catch.
    writeFileSync(dataPath, `${lines.slice(0, -1).join("\n")}\n`);
    expect(packIsComplete(dir)).toBe(true);

    await expect(readPack(dir)).rejects.toMatchObject({
      code: "STORE_UNAVAILABLE",
      message: expect.stringContaining(
        `expected at least ${manifest.tripleCount} triples, loaded ${lines.length - 1}`,
      ),
    });

    expect(existsSync(dataPath)).toBe(false);
    expect(existsSync(join(dir, DATA_FILE_SHA256))).toBe(false);
    expect(packIsComplete(dir)).toBe(false);

    const rebuilt = await build(inputs);
    expect(rebuilt.reused).toBe(false);
    expect(rebuilt.dir).toBe(dir);
    const session = await readPack(dir);
    expect(session.store.size).toBe(manifest.tripleCount);
  });

  it("a pack with no recorded count and an empty store beside a populated index is refused and discarded", async () => {
    const uniqueTtl = `${TTL}\nex:Uncounted a ex:Component ; rdfs:label "Uncounted" .\n`;
    const { dir } = await build([
      { path: "uncounted.ttl", content: uniqueTtl },
    ]);
    const manifestPath = join(dir, MANIFEST_FILE);
    const { tripleCount: _, ...uncounted } = JSON.parse(
      readFileSync(manifestPath, "utf-8"),
    ) as { tripleCount: number };
    writeFileSync(manifestPath, JSON.stringify(uncounted));
    // Well-formed n-quads that hold no statement.
    writeFileSync(join(dir, DATA_FILE), "# no statements\n");

    await expect(readPack(dir)).rejects.toMatchObject({
      code: "STORE_UNAVAILABLE",
    });

    expect(existsSync(join(dir, DATA_FILE))).toBe(false);
    expect(packIsComplete(dir)).toBe(false);
  });

  it("tolerates a benign superset (actual > recorded), not corruption", async () => {
    // A future ke counting change could load MORE triples than the manifest
    // recorded. That is not truncation, so boot must NOT reject it — otherwise
    // one counting change trips a fleet-wide false STORE_UNAVAILABLE. Simulate by
    // lowering the manifest's tripleCount below the dump's actual count.
    const uniqueTtl = `${TTL}\nex:Superset a ex:Component ; rdfs:label "Superset" .\n`;
    const { dir } = await build([{ path: "superset.ttl", content: uniqueTtl }]);
    const manifestPath = join(dir, MANIFEST_FILE);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
      tripleCount: number;
    };
    writeFileSync(
      manifestPath,
      JSON.stringify({ ...manifest, tripleCount: manifest.tripleCount - 1 }),
    );

    // The booted store holds one MORE triple than the (lowered) manifest — a
    // superset. On the pre-fix exact-equality guard this threw; now it boots.
    const session = await readPack(dir);
    expect(session.index.entities.length).toBeGreaterThan(0);
  });
});

describe("the pack dump", () => {
  // A load gives every blank node a new label, so two stores holding the
  // same quads are compared with the labels taken out.
  const readLines = (nquads: string) =>
    nquads
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/_:[0-9a-z]+/gi, "_:b"))
      .sort();
  const dumpInputs = (label: string) => [
    {
      path: `dump-${label}/definitions/shapes.ttl`,
      content: `${TTL}\nex:${label} a owl:Class ; rdfs:label "${label}" .\n`,
    },
    {
      path: `dump-${label}/data/things.ttl`,
      content: `@prefix ex: <https://pragma.canonical.com/sample#> .\nex:Nested ex:componentName "Nested" ; ex:part [ ex:componentName "Anonymous" ] .\n`,
    },
  ];

  it("holds the quads of a store made from the same sources, and a read gives them back", async () => {
    const inputs = dumpInputs("Same");
    const { dir } = await build(inputs);
    const fromSources = await createStore({
      engine: await loadEngine(),
      sources: inputs.map((input) => ({
        content: input.content,
        ...(input.path.includes("/definitions/")
          ? { graph: DEFINITIONS_GRAPH }
          : {}),
      })),
      prefixes: PREFIXES,
    });
    const session = await readPack(dir);
    const file = readFileSync(join(dir, DATA_FILE), "utf-8");
    const expected = readLines(fromSources.serialize());
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.some((line) => line.includes("_:b"))).toBe(true);
    expect(
      expected.some((line) => line.endsWith(`<${DEFINITIONS_GRAPH}> .`)),
    ).toBe(true);
    expect(readLines(file)).toEqual(expected);
    expect(readLines(session.store.serialize())).toEqual(expected);
    expect(readFileSync(join(dir, DATA_FILE_SHA256), "utf-8")).toBe(
      createHash("sha256").update(file).digest("hex"),
    );
  });

  it("is left as it was built by a read", async () => {
    const { dir } = await build(dumpInputs("Untouched"));
    const snapshot = () =>
      readdirSync(dir)
        .sort()
        .map((file) => [file, readFileSync(join(dir, file), "base64")]);
    const built = snapshot();

    await readPack(dir);

    expect(snapshot()).toEqual(built);
  });

  it("reads without its checksum file", async () => {
    const { dir } = await build(dumpInputs("Unchecked"));
    rmSync(join(dir, DATA_FILE_SHA256));

    const session = await readPack(dir);

    expect(session.store.size).toBeGreaterThan(0);
    expect(existsSync(join(dir, DATA_FILE_SHA256))).toBe(false);
  });

  it("a missing data.nq surfaces STORE_UNAVAILABLE", async () => {
    const { dir } = await build(dumpInputs("Missing"));
    rmSync(join(dir, DATA_FILE));

    await expect(readPack(dir)).rejects.toMatchObject({
      code: "STORE_UNAVAILABLE",
    });

    expect(existsSync(join(dir, DATA_FILE))).toBe(false);
  });

  it.each([
    ["no longer matches", false],
    ["matches", true],
  ])(
    "a data.nq that is not n-quads and %s its checksum is refused and discarded, and the next build replaces the pack",
    async (_, matching) => {
      const inputs = dumpInputs(matching ? "RuinedWhole" : "Ruined");
      const { dir } = await build(inputs);
      const first = await readPack(dir);
      const healthy = first.store.size;
      if (matching) writePackData(dir, "NOT VALID NQUADS <<<>>>");
      else writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");
      // The size gate cannot tell a ruined dump from a good one.
      expect(packIsComplete(dir)).toBe(true);

      await expect(readPack(dir)).rejects.toMatchObject({
        code: "STORE_UNAVAILABLE",
      });

      expect(existsSync(join(dir, DATA_FILE))).toBe(false);
      expect(existsSync(join(dir, DATA_FILE_SHA256))).toBe(false);
      expect(packIsComplete(dir)).toBe(false);

      const rebuilt = await build(inputs);
      expect(rebuilt.reused).toBe(false);
      expect(rebuilt.dir).toBe(dir);
      const session = await readPack(dir);
      expect(session.store.size).toBe(healthy);
    },
  );
});

describe("graphpack read — incomplete pack recovery (CLI + MCP)", () => {
  it("an incomplete pack is STORE_UNAVAILABLE with a `sources_update` tool recovery", async () => {
    // A dir with no manifest is an incomplete pack — readPack rejects before any
    // store boot. The recovery names both the CLI command and the MCP tool an
    // agent calls, so a cold agent isn't left with a CLI-only hint it can't run.
    const emptyDir = mkdtempSync(join(tmpdir(), "pragma-incomplete-pack-"));
    try {
      let caught: unknown;
      try {
        await readPack(emptyDir);
      } catch (error) {
        caught = error;
      }
      expect(caught).toMatchObject({ code: "STORE_UNAVAILABLE" });
      const recovery = (caught as { recovery?: Record<string, unknown> })
        .recovery;
      expect(recovery?.cli).toBe("recipes sources update");
      expect(recovery?.mcp).toMatchObject({ tool: "sources_update" });
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});

describe("the builder version recorded on reuse", () => {
  const stampedBy = async (version: string) =>
    (
      await buildPack([{ path: "stamp.ttl", content: `${TTL}\n# stamp` }], {
        name: "test-pack",
        version,
        sourceRef: "test:inline",
        prefixes: PREFIXES,
      })
    ).manifest.version;

  it("moves up to a newer CLI and never down to an older one", async () => {
    expect(await stampedBy("2.2.0")).toBe("2.2.0");
    // The cache directory is shared between projects, so an older CLI reusing
    // it must leave the record alone.
    expect(await stampedBy("2.1.0")).toBe("2.2.0");
    expect(await stampedBy("2.3.0")).toBe("2.3.0");
  });
});

/**
 * Plant a complete pack with a version-2 index at the flat `packs/<hash>/`
 * path, where a CLI that writes index format 2 put its packs.
 */
function writeLegacyPack(hash: string, manifest: object): string {
  const dir = join(packsCacheDir(), hash);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, DATA_FILE), "<urn:s> <urn:p> <urn:o> .\n");
  writeFileSync(join(dir, SCHEMA_FILE), "{}");
  writeFileSync(
    join(dir, INDEX_FILE),
    JSON.stringify({
      version: 2,
      contentHash: hash,
      prefixes: {},
      entities: [],
      instanceCountByType: {},
    }),
  );
  writeFileSync(join(dir, STORIES_FILE), "[]");
  writeFileSync(join(dir, MANIFEST_FILE), JSON.stringify(manifest));
  return dir;
}

/** The `version` field of a pack directory's `index.json`. */
function readIndexVersion(dir: string): unknown {
  return (
    JSON.parse(readFileSync(join(dir, INDEX_FILE), "utf-8")) as {
      version: unknown;
    }
  ).version;
}

describe("the pack cache is keyed by index format", () => {
  it("materializeEmbeddedPack does not reuse a complete pack in the old flat layout", async () => {
    // A cache of its own, so the embedded pack is not already materialized by
    // another test under the format segment.
    const shared = process.env.XDG_CACHE_HOME;
    const isolated = mkdtempSync(join(tmpdir(), "pragma-graphpack-legacy-"));
    process.env.XDG_CACHE_HOME = isolated;
    try {
      const manifest = embeddedManifest();
      const legacy = writeLegacyPack(manifest.contentHash, manifest);

      const dir = await materializeEmbeddedPack();
      expect(dir).toBe(packDir(manifest.contentHash));
      expect(dir).not.toBe(legacy);
      expect(readIndexVersion(dir)).toBe(PACK_INDEX_VERSION);
      // The old CLI's pack is left for the old CLI.
      expect(readIndexVersion(legacy)).toBe(2);
    } finally {
      process.env.XDG_CACHE_HOME = shared;
      rmSync(isolated, { recursive: true, force: true });
    }
    // 60s: a cold cache imports the multi-megabyte embedded payload.
  }, 60_000);

  it("buildPack does not reuse a complete pack in the old flat layout", async () => {
    const input = {
      path: "legacy.ttl",
      content: `${TTL}\nex:Legacy a ex:Component ; rdfs:label "Legacy" .\n`,
    };
    const hash = await contentHash([input]);
    const legacy = writeLegacyPack(hash, {
      name: "test-pack",
      version: "0.0.0",
      sourceRef: "test:inline",
      contentHash: hash,
      prefixes: PREFIXES,
      createdAt: new Date().toISOString(),
    });

    const result = await build([input]);
    expect(result.reused).toBe(false);
    expect(result.dir).toBe(packDir(hash));
    expect(result.dir).not.toBe(legacy);
    expect(readIndexVersion(result.dir)).toBe(PACK_INDEX_VERSION);
  });
});

describe("graphpack read — index format", () => {
  /** Build a pack of its own, then replace its index with `content`. */
  const packWithIndex = async (label: string, content: string) => {
    const { dir } = await build([
      {
        path: `${label}.ttl`,
        content: `${TTL}\nex:${label} a ex:Component ; rdfs:label "${label}" .\n`,
      },
    ]);
    writeFileSync(join(dir, INDEX_FILE), content);
    return dir;
  };

  /** The error `readPack` rejects with. */
  const readError = async (dir: string): Promise<unknown> => {
    try {
      await readPack(dir);
    } catch (error) {
      return error;
    }
    return undefined;
  };

  it("an index from a newer CLI is STORE_UNAVAILABLE naming the upgrade", async () => {
    const dir = await packWithIndex(
      "NewerFormat",
      JSON.stringify({ version: 99, contentHash: "x", entities: [] }),
    );
    const caught = (await readError(dir)) as {
      code?: string;
      message?: string;
      recovery?: Record<string, unknown>;
    };
    expect(caught).toMatchObject({ code: "STORE_UNAVAILABLE" });
    expect(caught.message).toContain("newer");
    expect(caught.message).not.toMatch(/expected|received|invalid/i);
    expect(caught.recovery?.cli).toBe("recipes upgrade");
    expect(caught.recovery?.mcp).toMatchObject({ tool: "upgrade" });
    expect(caught.recovery?.message).toContain(dir);
  });

  it.each([
    ["malformed JSON", "not json"],
    ["a shape the schema rejects", JSON.stringify({ version: 3 })],
  ])(
    "an index holding %s is STORE_UNAVAILABLE, unreadable",
    async (_label, content) => {
      const dir = await packWithIndex(`Unreadable${content.length}`, content);
      const caught = (await readError(dir)) as {
        code?: string;
        message?: string;
        recovery?: Record<string, unknown>;
      };
      expect(caught).toMatchObject({ code: "STORE_UNAVAILABLE" });
      expect(caught.message).toContain("unreadable");
      expect(caught.message).not.toMatch(/expected|received/i);
      expect(caught.recovery?.cli).toBe("recipes sources update");
    },
  );
});

describe("graphpack read — extraction format", () => {
  it("a pack of an earlier format is STORE_UNAVAILABLE naming both, and a build of its sources reads", async () => {
    const inputs = [
      {
        path: "format.ttl",
        content: `${TTL}\nex:Format a ex:Component ; rdfs:label "Format" .\n`,
      },
    ];
    const built = await build(inputs);
    const older = copyPackAsOlderFormat(built.dir);
    // What an upgrade finds: the earlier version's pack, and none of its own.
    rmSync(built.dir, { recursive: true });
    expect(packIsComplete(older.dir)).toBe(true);

    await expect(readPack(older.dir)).rejects.toMatchObject({
      code: "STORE_UNAVAILABLE",
      message: expect.stringMatching(
        new RegExp(
          `version ${older.version} .*expected ${ARTIFACT_VERSION}\\b`,
        ),
      ),
      recovery: {
        cli: "recipes sources update",
        mcp: { tool: "sources_update" },
      },
    });

    // The earlier version may still be installed: its pack is left to it.
    expect(packIsComplete(older.dir)).toBe(true);
    const rebuilt = await build(inputs);
    expect(rebuilt.reused).toBe(false);
    expect(rebuilt.dir).not.toBe(older.dir);
    const session = await readPack(rebuilt.dir);
    expect(session.schema.getType("Component")).toBeDefined();
  });
});
