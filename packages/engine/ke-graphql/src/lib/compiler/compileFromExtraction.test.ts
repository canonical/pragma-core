import { createTestStore } from "@canonical/ke/testing";
import { GraphQLString } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  DS_REALISTIC_TTL,
  MINIMAL_TTL,
  PREFIXES,
} from "../../testing/index.js";
import { deserializeExtraction, serializeExtraction } from "./artifact.js";
import compile from "./compile.js";
import compileFromExtraction from "./compileFromExtraction.js";
import { ARTIFACT_VERSION } from "./constants.js";
import type { CompileOptions, RuntimeOptions, SchemaOptions } from "./types.js";

let cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

const boot = async (ttl: string) => {
  const { store, cleanup } = await createTestStore({ ttl, prefixes: PREFIXES });
  cleanups.push(cleanup);
  return store;
};

/** The SDL a boot from `artifact` prints: only a full validation prints one. */
const bootedSdl = (artifact: string, options: RuntimeOptions = {}): string =>
  compileFromExtraction(artifact, options, { assumeValid: false }).sdl;

/** One value per schema option that changes the SDL of MINIMAL_TTL. */
const SCHEMA_OPTIONS = {
  mappings: { mappings: { "ex:name": { graphqlName: "title" } } },
  relay: { relay: false },
  incremental: { incremental: true },
  nonNullOverrides: { nonNullOverrides: { Thing: ["name"] } },
  mode: { mode: "auto" },
  prefixing: { prefixing: "all" },
  validationReport: { validationReport: false },
  provider: { provider: "library" },
  revision: { revision: "a1b2c3d" },
  standardVocabFields: {
    standardVocabFields: {
      Thing: { "http://www.w3.org/2000/01/rdf-schema#label": "label" },
    },
  },
} satisfies Record<keyof SchemaOptions, SchemaOptions>;

const EXTENDED: CompileOptions = {
  provider: "library",
  extensions: {
    Thing: { shout: { type: GraphQLString, resolve: () => "WIDGET" } },
  },
  onRuntimeWarning: () => {},
  loaderCache: "process",
  processCacheSize: 10,
};

describe("compileFromExtraction", () => {
  it.each(Object.entries<SchemaOptions>(SCHEMA_OPTIONS))(
    "prints the schema that was built with %s",
    async (_, options) => {
      const store = await boot(MINIMAL_TTL);
      const live = await compile(store, options);
      // Guards against an empty pass: the option must change this schema.
      expect(live.sdl).not.toBe((await compile(store)).sdl);

      const artifact = serializeExtraction(live.extraction, "0", options);

      expect(bootedSdl(artifact)).toBe(live.sdl);
    },
  );

  it("prints the schema that was built with several options together", async () => {
    const store = await boot(DS_REALISTIC_TTL);
    const options: SchemaOptions = {
      incremental: true,
      validationReport: false,
      prefixing: "all",
      provider: "library",
      revision: "a1b2c3d",
    };
    const live = await compile(store, options);

    const artifact = serializeExtraction(live.extraction, "0", options);

    expect(bootedSdl(artifact)).toBe(live.sdl);
  });

  it("reads artifacts that hold schema options only, and adds extensions when they are passed again", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    expect(live.sdl).toContain("shout");

    const artifact = serializeExtraction(live.extraction, "0", EXTENDED);

    expect(deserializeExtraction(artifact).options).toEqual({
      provider: "library",
    });
    expect(bootedSdl(artifact)).not.toContain("shout");
    expect(bootedSdl(artifact, { extensions: EXTENDED.extensions })).toBe(
      live.sdl,
    );
  });

  it("ignores a schema option that untyped code passes", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const artifact = serializeExtraction(live.extraction, "0", {});
    const untyped = JSON.parse('{ "relay": false }');

    expect(bootedSdl(artifact, untyped)).toBe(live.sdl);
  });

  it("refuses an artifact of the format before, which does not say its options", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const { options: _, ...before } = JSON.parse(
      serializeExtraction(live.extraction, "0", {}),
    );
    const version = ARTIFACT_VERSION - 1;

    expect(() =>
      compileFromExtraction(JSON.stringify({ ...before, version })),
    ).toThrow(
      `version ${version} is not supported (expected ${ARTIFACT_VERSION}) — regenerate it`,
    );
  });
});
