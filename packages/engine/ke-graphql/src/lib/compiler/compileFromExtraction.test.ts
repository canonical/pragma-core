import type { Store } from "@canonical/ke";
import { createTestStore } from "@canonical/ke/testing";
import { GraphQLString, graphql } from "graphql";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DS_REALISTIC_TTL,
  MINIMAL_TTL,
  PREFIXES,
} from "../../testing/index.js";
import { deserializeExtraction, serializeExtraction } from "./artifact.js";
import compile from "./compile.js";
import compileFromExtraction from "./compileFromExtraction.js";
import { ARTIFACT_VERSION } from "./constants.js";
import type {
  CompileOptions,
  RuntimeOptions,
  SchemaOptions,
  SerializedExtraction,
} from "./types.js";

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
const printBootedSdl = (
  artifact: string | SerializedExtraction,
  options: RuntimeOptions = {},
): string =>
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

/** A second entity, whose count is not an integer. */
const TWO_THINGS_TTL = `${MINIMAL_TTL}
ex:gadget a ex:Thing ; ex:name "Gadget" ; ex:count "many" .`;

/**
 * Boots TWO_THINGS_TTL from an artifact with `options`. `read` asks for one
 * thing over a context of its own, as a request does, and gives the thing with
 * the number of queries the store was asked for it.
 */
const bootTwoThings = async (options: RuntimeOptions) => {
  const store = await boot(TWO_THINGS_TTL);
  const { extraction } = await compile(store);
  const booted = compileFromExtraction(
    serializeExtraction(extraction, "0", {}),
    options,
  );
  // A store is frozen: the reads go through a copy that counts its queries.
  const query = vi.fn(store.query.bind(store));
  const counted: Store = { ...store, query: query as Store["query"] };
  return async (uri: string) => {
    query.mockClear();
    const result = await graphql({
      schema: booted.schema,
      source: `{ thing(uri: "${uri}") { name count } }`,
      contextValue: booted.createContext(counted),
    });
    expect(result.errors).toBeUndefined();
    return { thing: result.data?.thing, queries: query.mock.calls.length };
  };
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

      expect(printBootedSdl(artifact)).toBe(live.sdl);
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

    expect(printBootedSdl(artifact)).toBe(live.sdl);
  });

  it("reads artifacts that hold schema options only, and adds extensions when they are passed again", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    expect(live.sdl).toContain("shout");

    const artifact = serializeExtraction(live.extraction, "0", EXTENDED);

    expect(deserializeExtraction(artifact).options).toEqual({
      provider: "library",
    });
    expect(printBootedSdl(artifact)).not.toContain("shout");
    expect(printBootedSdl(artifact, { extensions: EXTENDED.extensions })).toBe(
      live.sdl,
    );
  });

  it("reports a value it cannot coerce to the onRuntimeWarning of the boot", async () => {
    const onRuntimeWarning = vi.fn();
    const read = await bootTwoThings({ onRuntimeWarning });

    const { thing } = await read("ex:gadget");

    expect(thing).toEqual({ name: "Gadget", count: null });
    expect(onRuntimeWarning).toHaveBeenCalledWith(
      expect.objectContaining({ value: "many" }),
    );
  });

  it("shares the caches of its contexts only when the boot sets loaderCache", async () => {
    const shared = await bootTwoThings({ loaderCache: "process" });
    expect((await shared("ex:widget")).queries).toBeGreaterThan(0);
    expect((await shared("ex:widget")).queries).toBe(0);

    const perRequest = await bootTwoThings({});
    expect((await perRequest("ex:widget")).queries).toBeGreaterThan(0);
    expect((await perRequest("ex:widget")).queries).toBeGreaterThan(0);
  });

  it("bounds the shared caches by the processCacheSize of the boot", async () => {
    const onRuntimeWarning = () => {};
    const rereadAfterAnother = async (options: RuntimeOptions) => {
      const read = await bootTwoThings({
        loaderCache: "process",
        onRuntimeWarning,
        ...options,
      });
      await read("ex:widget");
      await read("ex:gadget");
      return (await read("ex:widget")).queries;
    };

    expect(await rereadAfterAnother({ processCacheSize: 2 })).toBe(0);
    expect(await rereadAfterAnother({ processCacheSize: 1 })).toBeGreaterThan(
      0,
    );
  });

  it.each(Object.entries<SchemaOptions>(SCHEMA_OPTIONS))(
    "prints the schema of a compile with %s from an artifact whose options are replaced",
    async (_, options) => {
      const store = await boot(MINIMAL_TTL);
      const { extraction } = await compile(store);
      const artifact: SerializedExtraction = JSON.parse(
        serializeExtraction(extraction, "0", {}),
      );

      expect(printBootedSdl({ ...artifact, options })).toBe(
        (await compile(store, options)).sdl,
      );
    },
  );

  it("ignores a schema option that untyped code passes", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const artifact = serializeExtraction(live.extraction, "0", {});
    const untyped = JSON.parse('{ "relay": false }');

    expect(printBootedSdl(artifact, untyped)).toBe(live.sdl);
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
