import type { Store } from "@canonical/ke";
import { createTestStore } from "@canonical/ke/testing";
import {
  GraphQLEnumType,
  GraphQLInputObjectType,
  GraphQLInt,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLScalarType,
  GraphQLString,
  graphql,
} from "graphql";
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
  CustomMappings,
  RuntimeOptions,
  SchemaExtensions,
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

const EXTENDED_QUERY = {
  motto: { type: GraphQLString, resolve: () => "ad astra" },
};

const EXTENDED_THING = {
  whisper: { type: GraphQLString, resolve: () => "widget" },
  shout: { type: GraphQLString, resolve: () => "WIDGET" },
};

/** Options that are not the defaults, with extensions of two types. */
const EXTENDED: CompileOptions = {
  provider: "library",
  prefixing: "all",
  extensions: { Thing: EXTENDED_THING, Query: EXTENDED_QUERY },
  onRuntimeWarning: () => {},
  loaderCache: "process",
  processCacheSize: 10,
};

/** Every schema option, with the value a compile without options uses. */
const DEFAULTS: Required<SchemaOptions> = {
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
};

/** A scalar that extensions bring, described and specified as given. */
const makeStamp = (description: string, specifiedByURL: string) =>
  new GraphQLScalarType({ name: "Stamp", description, specifiedByURL });

/** An enum that extensions bring, with the members named. */
const makeTone = (...members: string[]) =>
  new GraphQLEnumType({
    name: "Tone",
    values: Object.fromEntries(members.map((member) => [member, {}])),
  });

/** An input object that extensions bring, with one more member when `strict`. */
const makeFilter = (strict: boolean) =>
  new GraphQLInputObjectType({
    name: "Filter",
    fields: {
      prefix: { type: GraphQLString },
      ...(strict ? { limit: { type: new GraphQLNonNull(GraphQLInt) } } : {}),
    },
  });

/** An object type that extensions bring, with the fields named. */
const makeExtra = (...fields: string[]) =>
  new GraphQLObjectType({
    name: "Extra",
    fields: Object.fromEntries(
      fields.map((field) => [field, { type: GraphQLInt }]),
    ),
  });

const HEADING =
  "ke-graphql: the extensions of this boot are not defined as the extraction artifact holds those of its compile:";

const REMEDY =
  "Pass compileFromExtraction the `extensions` that `compile` was given, or build the artifact again with those of this boot. An artifact built by another version of ke-graphql is built again too: it holds each definition as that version printed it.";

/**
 * Extensions whose field returns `Outer`, a type they bring, which alone
 * refers to `Inner`, described as given.
 */
const nestTypes = (innerDescription: string) => {
  const inner = new GraphQLObjectType({
    name: "Inner",
    description: innerDescription,
    fields: { label: { type: GraphQLString } },
  });
  const outer = new GraphQLObjectType({
    name: "Outer",
    fields: { inner: { type: inner } },
  });
  return { Query: { outer: { type: outer, resolve: () => null } } };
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
  const booted = compileFromExtraction(
    serializeExtraction(await compile(store), "0"),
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

      const artifact = serializeExtraction(live, "0");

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

    const artifact = serializeExtraction(live, "0");

    expect(printBootedSdl(artifact)).toBe(live.sdl);
  });

  it("prints the schema that was built with options that are not the defaults and with extensions, when the extensions are passed again", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    expect(live.sdl).toContain("shout");
    expect(live.sdl).toContain("# provider: library");
    expect(live.sdl).toContain("# prefixing: all");

    const artifact = serializeExtraction(live, "0");

    expect(printBootedSdl(artifact, { extensions: EXTENDED.extensions })).toBe(
      live.sdl,
    );
  });

  it("prints the same schema when the extensions are passed again as a function", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);

    const artifact = serializeExtraction(live, "0");

    expect(
      printBootedSdl(artifact, {
        extensions: () => EXTENDED.extensions as SchemaExtensions,
      }),
    ).toBe(live.sdl);
  });

  it("gives a result that serializes to the artifact it was booted from", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");

    const booted = compileFromExtraction(artifact, {
      extensions: EXTENDED.extensions,
    });

    expect(serializeExtraction(booted, "0")).toBe(artifact);
  });

  it("serializes the options its schema was built with, whatever is done afterwards to those it was given", async () => {
    const mappings = { "ex:name": { graphqlName: "title" } };
    const nonNullOverrides = { Thing: ["title"] };
    const live = await compile(await boot(MINIMAL_TTL), {
      mappings,
      nonNullOverrides,
    });
    const artifact = serializeExtraction(live, "0");

    Object.assign(mappings, { "ex:count": { graphqlName: "total" } });
    nonNullOverrides.Thing.push("total");

    expect(live.schemaOptions.mappings).toEqual({
      "ex:name": { graphqlName: "title" },
    });
    expect(live.schemaOptions.nonNullOverrides).toEqual({ Thing: ["title"] });
    expect(serializeExtraction(live, "0")).toBe(artifact);
    expect(printBootedSdl(serializeExtraction(live, "0"))).toBe(live.sdl);
  });

  it("gives a result whose schema options and extension definitions cannot be written to", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);

    expect(() => {
      (live.schemaOptions as SchemaOptions).relay = false;
    }).toThrow(TypeError);
    expect(() => {
      (live.schemaOptions.mappings as CustomMappings)["ex:name"] = {};
    }).toThrow(TypeError);
    expect(() => {
      (live.extensionDefinitions as Record<string, string>).Extra = "";
    }).toThrow(TypeError);
  });

  it("states every schema option in the artifact, a default as the value the compile used", async () => {
    const store = await boot(MINIMAL_TTL);

    const defaults = deserializeExtraction(
      serializeExtraction(await compile(store), "0"),
    );
    const extended = deserializeExtraction(
      serializeExtraction(await compile(store, EXTENDED), "0"),
    );

    expect(defaults.options).toEqual(DEFAULTS);
    expect(defaults.extensionDefinitions).toEqual({});
    expect(extended.options).toEqual({
      ...DEFAULTS,
      provider: "library",
      prefixing: "all",
    });
    expect(extended.extensionDefinitions).toEqual({
      "Query.motto": "motto: String",
      "Thing.shout": "shout: String",
      "Thing.whisper": "whisper: String",
    });
  });

  it("leaves a type that the extensions give no field out of the artifact", async () => {
    const live = await compile(await boot(MINIMAL_TTL), {
      extensions: { Thing: {} },
    });

    expect(live.extensionDefinitions).toEqual({});
    expect(printBootedSdl(serializeExtraction(live, "0"))).toBe(live.sdl);
  });

  it("prints the schema that was built with extensions that bring types, when they are passed again", async () => {
    const extend = () => ({
      Query: {
        extra: { type: makeExtra("a") },
        toned: {
          type: makeTone("LOUD"),
          args: { filter: { type: makeFilter(false) } },
        },
        stamp: { type: makeStamp("A time.", "https://example.org/stamp") },
      },
    });
    const live = await compile(await boot(MINIMAL_TTL), {
      extensions: extend(),
    });
    expect(live.sdl).toContain("input Filter");

    const artifact = serializeExtraction(live, "0");

    expect(
      Object.keys(deserializeExtraction(artifact).extensionDefinitions),
    ).toEqual([
      "Query.extra",
      "Query.toned",
      "Query.stamp",
      "Extra",
      "Filter",
      "Stamp",
      "Tone",
    ]);
    expect(printBootedSdl(artifact, { extensions: extend() })).toBe(live.sdl);
  });

  it("refuses a boot without the extensions the schema was compiled with", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");

    const message = [
      "ke-graphql: the extraction artifact was compiled with extensions, and this boot was given none, or some that define nothing. It does not define:",
      "  Query.motto",
      "  Thing.whisper",
      "  Thing.shout",
      REMEDY,
    ].join("\n");

    expect(() => compileFromExtraction(artifact)).toThrow(message);
    expect(() =>
      compileFromExtraction(artifact, { extensions: { Query: {} } }),
    ).toThrow(message);
  });

  it("refuses a boot whose extensions add other fields than those the schema was compiled with", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const { whisper: _, ...shoutOnly } = EXTENDED_THING;

    expect(() =>
      compileFromExtraction(artifact, {
        extensions: { Query: EXTENDED_QUERY, Thing: shoutOnly },
      }),
    ).toThrow([HEADING, "  Thing.whisper is not defined", REMEDY].join("\n"));
  });

  it("refuses a boot whose extensions define a field with another type or other arguments", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const counted = {
      motto: {
        type: GraphQLInt,
        args: { n: { type: GraphQLInt } },
        resolve: () => 1,
      },
    };

    expect(() =>
      compileFromExtraction(artifact, {
        extensions: { Query: counted, Thing: EXTENDED_THING },
      }),
    ).toThrow(
      [
        HEADING,
        "  Query.motto is defined as",
        "      motto(n: Int): Int",
        "    and was at the compile",
        "      motto: String",
        REMEDY,
      ].join("\n"),
    );
  });

  it("refuses a boot whose extensions describe a field otherwise", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const described = {
      motto: { ...EXTENDED_QUERY.motto, description: "Words to live by." },
    };

    expect(() =>
      compileFromExtraction(artifact, {
        extensions: { Query: described, Thing: EXTENDED_THING },
      }),
    ).toThrow(
      [
        HEADING,
        "  Query.motto is defined as",
        '      """Words to live by."""',
        "      motto: String",
        "    and was at the compile",
        "      motto: String",
        REMEDY,
      ].join("\n"),
    );
  });

  it("refuses a boot whose extensions give the fields of a type in another order, which prints another schema", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const { whisper, shout } = EXTENDED_THING;

    expect(() =>
      compileFromExtraction(artifact, {
        extensions: { Query: EXTENDED_QUERY, Thing: { shout, whisper } },
      }),
    ).toThrow(
      [
        HEADING,
        "  the fields of a type are given in another order:",
        "      Query.motto, Thing.shout, Thing.whisper",
        "    and were at the compile",
        "      Query.motto, Thing.whisper, Thing.shout",
        REMEDY,
      ].join("\n"),
    );
  });

  it("boots the same schema from extensions that name their types in another order", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);

    expect(
      printBootedSdl(serializeExtraction(live, "0"), {
        extensions: { Query: EXTENDED_QUERY, Thing: EXTENDED_THING },
      }),
    ).toBe(live.sdl);
  });

  it("boots the same schema with other resolvers, which it cannot compare", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const quiet = {
      motto: { type: GraphQLString, resolve: () => "per aspera" },
    };

    expect(
      printBootedSdl(artifact, {
        extensions: { Query: quiet, Thing: EXTENDED_THING },
      }),
    ).toBe(live.sdl);
  });

  it("refuses a boot with extensions when the schema was compiled with none", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const artifact = serializeExtraction(live, "0");

    expect(() =>
      compileFromExtraction(artifact, { extensions: EXTENDED.extensions }),
    ).toThrow(
      [
        HEADING,
        "  Query.motto is defined, and was not at the compile",
        "  Thing.whisper is defined, and was not at the compile",
        "  Thing.shout is defined, and was not at the compile",
        REMEDY,
      ].join("\n"),
    );
  });

  it("lists every difference between the extensions of a boot and those of the compile, one to a line", async () => {
    const live = await compile(await boot(MINIMAL_TTL), EXTENDED);
    const artifact = serializeExtraction(live, "0");
    const { whisper: _, ...shoutOnly } = EXTENDED_THING;

    expect(() =>
      compileFromExtraction(artifact, {
        extensions: {
          Query: { motto: { type: GraphQLInt }, slogan: EXTENDED_QUERY.motto },
          Thing: shoutOnly,
        },
      }),
    ).toThrow(
      [
        HEADING,
        "  Thing.whisper is not defined",
        "  Query.motto is defined as",
        "      motto: Int",
        "    and was at the compile",
        "      motto: String",
        "  Query.slogan is defined, and was not at the compile",
        REMEDY,
      ].join("\n"),
    );
  });

  it("refuses a boot whose extensions bring a type that only another of their types refers to, defined otherwise", async () => {
    const live = await compile(await boot(MINIMAL_TTL), {
      extensions: nestTypes("Within."),
    });
    const artifact = serializeExtraction(live, "0");

    expect(() =>
      compileFromExtraction(artifact, { extensions: nestTypes("Inside.") }),
    ).toThrow(
      [
        HEADING,
        "  Inner is defined as",
        '      """Inside."""',
        "      type Inner {",
        "        label: String",
        "      }",
        "    and was at the compile",
        '      """Within."""',
        "      type Inner {",
        "        label: String",
        "      }",
        REMEDY,
      ].join("\n"),
    );
  });

  it.each([
    [
      "an object type with another field",
      makeExtra("a"),
      makeExtra("a", "b"),
      [
        "  Extra is defined as",
        "      type Extra {",
        "        a: Int",
        "        b: Int",
        "      }",
        "    and was at the compile",
        "      type Extra {",
        "        a: Int",
        "      }",
      ],
    ],
    [
      "an enum with another member",
      makeTone("LOUD"),
      makeTone("LOUD", "QUIET"),
      [
        "  Tone is defined as",
        "      enum Tone {",
        "        LOUD",
        "        QUIET",
        "      }",
        "    and was at the compile",
        "      enum Tone {",
        "        LOUD",
        "      }",
      ],
    ],
    [
      "a scalar described and specified otherwise",
      makeStamp("A time.", "https://example.org/stamp"),
      makeStamp("An instant.", "https://example.org/instant"),
      [
        "  Stamp is defined as",
        '      """An instant."""',
        '      scalar Stamp @specifiedBy(url: "https://example.org/instant")',
        "    and was at the compile",
        '      """A time."""',
        '      scalar Stamp @specifiedBy(url: "https://example.org/stamp")',
      ],
    ],
  ])(
    "refuses a boot whose extensions bring %s",
    async (_, compiled, booted, difference) => {
      const live = await compile(await boot(MINIMAL_TTL), {
        extensions: { Query: { extra: { type: compiled } } },
      });
      const artifact = serializeExtraction(live, "0");

      expect(() =>
        compileFromExtraction(artifact, {
          extensions: { Query: { extra: { type: booted } } },
        }),
      ).toThrow([HEADING, ...difference, REMEDY].join("\n"));
    },
  );

  it("refuses a boot whose extensions bring an input object with another required member as the type of an argument", async () => {
    const extend = (strict: boolean) => ({
      Query: {
        found: {
          type: GraphQLString,
          args: { filter: { type: makeFilter(strict) } },
        },
      },
    });
    const live = await compile(await boot(MINIMAL_TTL), {
      extensions: extend(false),
    });
    const artifact = serializeExtraction(live, "0");

    expect(() =>
      compileFromExtraction(artifact, { extensions: extend(true) }),
    ).toThrow(
      [
        HEADING,
        "  Filter is defined as",
        "      input Filter {",
        "        prefix: String",
        "        limit: Int!",
        "      }",
        "    and was at the compile",
        "      input Filter {",
        "        prefix: String",
        "      }",
        REMEDY,
      ].join("\n"),
    );
  });

  it("boots the same schema when the types its extensions bring have other functions, which it cannot compare", async () => {
    const extend = (value: number, serialize: (value: unknown) => unknown) => ({
      Query: {
        tone: {
          type: new GraphQLEnumType({
            name: "Tone",
            values: { LOUD: { value } },
          }),
        },
        stamp: {
          type: new GraphQLScalarType({ name: "Stamp", serialize }),
        },
      },
    });
    const live = await compile(await boot(MINIMAL_TTL), {
      extensions: extend(1, String),
    });

    expect(
      printBootedSdl(serializeExtraction(live, "0"), {
        extensions: extend(2, Number),
      }),
    ).toBe(live.sdl);
  });

  it("boots with other extensions from an artifact whose extensionDefinitions are replaced", async () => {
    const store = await boot(MINIMAL_TTL);
    const artifact: SerializedExtraction = JSON.parse(
      serializeExtraction(await compile(store), "0"),
    );

    expect(
      printBootedSdl(
        {
          ...artifact,
          extensionDefinitions: { "Thing.shout": "shout: String" },
        },
        { extensions: { Thing: { shout: EXTENDED_THING.shout } } },
      ),
    ).toContain("shout");
  });

  it("refuses an artifact that states no options", async () => {
    const { options: _, ...stated } = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );
    const message =
      "ke-graphql: extraction artifact states no `options`, the options that shape its schema — regenerate it";

    expect(() => compileFromExtraction(stated)).toThrow(message);
    expect(() => compileFromExtraction({ ...stated, options: null })).toThrow(
      message,
    );
  });

  it("refuses an artifact that leaves a schema option to a default", async () => {
    const artifact: SerializedExtraction = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );
    const { mode: _, ...withoutMode } = artifact.options;

    expect(() =>
      compileFromExtraction({
        ...artifact,
        options: withoutMode as SerializedExtraction["options"],
      }),
    ).toThrow(
      "ke-graphql: the `options` of the extraction artifact state no value for `mode`, and a boot applies no default — regenerate the artifact; or, if its options were replaced, leave out a replacement that is `undefined`, which erases the value",
    );
    expect(() =>
      compileFromExtraction(
        JSON.stringify({
          ...artifact,
          options: { ...withoutMode, relay: null },
        }),
      ),
    ).toThrow(
      "ke-graphql: the `options` of the extraction artifact state no value for `relay`, `mode`, and a boot applies no default — regenerate the artifact; or, if its options were replaced, leave out a replacement that is `undefined`, which erases the value",
    );
  });

  it("refuses options replaced by undefined, and says that the replacement erased them", async () => {
    const artifact: SerializedExtraction = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );
    const replacement: SchemaOptions = { validationReport: undefined };

    expect(() =>
      compileFromExtraction({
        ...artifact,
        options: {
          ...artifact.options,
          ...replacement,
        } as SerializedExtraction["options"],
      }),
    ).toThrow(
      "state no value for `validationReport`, and a boot applies no default — regenerate the artifact; or, if its options were replaced, leave out a replacement that is `undefined`, which erases the value",
    );
  });

  it.each([
    ["relay", "false", 'options.relay is "false", where true or false'],
    ["relay", 0, "options.relay is 0, where true or false"],
    ["incremental", 1, "options.incremental is 1, where true or false"],
    [
      "validationReport",
      "no",
      'options.validationReport is "no", where true or false',
    ],
    [
      "mode",
      "bogus",
      'options.mode is "bogus", where one of "auto", "annotated", "explicit"',
    ],
    [
      "prefixing",
      true,
      'options.prefixing is true, where one of "none", "all"',
    ],
    ["provider", 5, "options.provider is 5, where a string"],
    ["revision", {}, "options.revision is {}, where a string"],
    ["mappings", [], "options.mappings is [], where an object"],
    [
      "mappings",
      { "ex:name": "title" },
      'options.mappings["ex:name"] is "title", where an object',
    ],
    [
      "mappings",
      { "ex:name": { graphqlName: "title", singular: "yes" } },
      'options.mappings["ex:name"].singular is "yes", where true or false',
    ],
    [
      "mappings",
      { "ex:name": { inverse: { graphqlName: 1 } } },
      'options.mappings["ex:name"].inverse.graphqlName is 1, where a string',
    ],
    [
      "nonNullOverrides",
      "x",
      'options.nonNullOverrides is "x", where an object',
    ],
    [
      "nonNullOverrides",
      { Thing: "name" },
      'options.nonNullOverrides["Thing"] is "name", where an array',
    ],
    [
      "nonNullOverrides",
      { Thing: ["name", 2] },
      'options.nonNullOverrides["Thing"][1] is 2, where a string',
    ],
    [
      "standardVocabFields",
      3,
      "options.standardVocabFields is 3, where an object",
    ],
    [
      "standardVocabFields",
      { Thing: { "ex:label": ["label"] } },
      'options.standardVocabFields["Thing"]["ex:label"] is ["label"], where a string',
    ],
  ])(
    "refuses an artifact that states %s as %j",
    async (name, value, described) => {
      const artifact: SerializedExtraction = JSON.parse(
        serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
      );

      expect(() =>
        compileFromExtraction(
          JSON.stringify({
            ...artifact,
            options: { ...artifact.options, [name]: value },
          }),
        ),
      ).toThrow(
        [
          "ke-graphql: the extraction artifact holds values of another kind than they must be:",
          `  ${described} is expected`,
          "Regenerate the artifact, giving the compile a value of that kind if this one came from its options; or, if the artifact was changed on purpose, state a value of that kind there.",
        ].join("\n"),
      );
    },
  );

  it("boots from an artifact whose mappings hold every member a mapping has, and one it has not", async () => {
    const store = await boot(MINIMAL_TTL);
    const mappings = {
      "ex:name": {
        graphqlName: "title",
        singular: true,
        abstract: false,
        embeddable: false,
        inverse: { graphqlName: "titled" },
        note: "kept",
      },
    };
    const live = await compile(store, { mappings });

    expect(printBootedSdl(serializeExtraction(live, "0"))).toBe(live.sdl);
  });

  it("names every value that an artifact holds as another kind, one to a line, and cuts a long one", async () => {
    const artifact: SerializedExtraction = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );

    expect(() =>
      compileFromExtraction(
        JSON.stringify({
          ...artifact,
          options: {
            ...artifact.options,
            relay: "no",
            provider: { name: "x".repeat(80) },
          },
          extensionDefinitions: { "Query.motto": 1, "Query.slogan": 2 },
        }),
      ),
    ).toThrow(
      [
        "ke-graphql: the extraction artifact holds values of another kind than they must be:",
        '  options.relay is "no", where true or false is expected',
        `  options.provider is {"name":"${"x".repeat(51)}…, where a string is expected`,
        '  extensionDefinitions["Query.motto"] is 1, where a string is expected',
        "Regenerate the artifact, giving the compile a value of that kind if this one came from its options; or, if the artifact was changed on purpose, state a value of that kind there.",
      ].join("\n"),
    );
  });

  it("names a value that code left undefined inside an option of a parsed artifact", async () => {
    const artifact: SerializedExtraction = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );
    const nonNullOverrides = { Thing: undefined } as unknown as Record<
      string,
      string[]
    >;

    expect(() =>
      compileFromExtraction({
        ...artifact,
        options: { ...artifact.options, nonNullOverrides },
      }),
    ).toThrow(
      '  options.nonNullOverrides["Thing"] is undefined, where an array is expected',
    );
  });

  it.each([
    [[], "extensionDefinitions is [], where an object"],
    ["motto", 'extensionDefinitions is "motto", where an object'],
    [
      { Query: { motto: "motto: String" } },
      'extensionDefinitions["Query"] is {"motto":"motto: String"}, where a string',
    ],
  ])(
    "refuses an artifact that states what its extensions defined as %j",
    async (extensionDefinitions, described) => {
      const artifact = JSON.parse(
        serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
      );

      expect(() =>
        compileFromExtraction({ ...artifact, extensionDefinitions }),
      ).toThrow(
        [
          "ke-graphql: the extraction artifact holds values of another kind than they must be:",
          `  ${described} is expected`,
          "Regenerate the artifact, giving the compile a value of that kind if this one came from its options; or, if the artifact was changed on purpose, state a value of that kind there.",
        ].join("\n"),
      );
    },
  );

  it("refuses an artifact that does not state what its extensions defined", async () => {
    const { extensionDefinitions: _, ...stated } = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );
    const message =
      "ke-graphql: extraction artifact states no `extensionDefinitions`, what its extensions defined — regenerate it";

    expect(() => compileFromExtraction(stated)).toThrow(message);
    expect(() =>
      compileFromExtraction({ ...stated, extensionDefinitions: null }),
    ).toThrow(message);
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
      const artifact: SerializedExtraction = JSON.parse(
        serializeExtraction(await compile(store), "0"),
      );

      expect(
        printBootedSdl({
          ...artifact,
          options: { ...artifact.options, ...options },
        }),
      ).toBe((await compile(store, options)).sdl);
    },
  );

  it("ignores a schema option that untyped code passes", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const artifact = serializeExtraction(live, "0");
    const untyped = JSON.parse('{ "relay": false }');

    expect(printBootedSdl(artifact, untyped)).toBe(live.sdl);
  });

  it("refuses an artifact whose version is the supported number as text, and shows it so", async () => {
    const artifact = JSON.parse(
      serializeExtraction(await compile(await boot(MINIMAL_TTL)), "0"),
    );

    expect(() =>
      compileFromExtraction({ ...artifact, version: String(ARTIFACT_VERSION) }),
    ).toThrow(
      `version "${ARTIFACT_VERSION}" is not supported (expected ${ARTIFACT_VERSION}) — regenerate it`,
    );
  });

  it("refuses an artifact of the format before, which does not say its options", async () => {
    const live = await compile(await boot(MINIMAL_TTL));
    const {
      options: _,
      extensionDefinitions: __,
      ...before
    } = JSON.parse(serializeExtraction(live, "0"));
    const version = ARTIFACT_VERSION - 1;

    expect(() =>
      compileFromExtraction(JSON.stringify({ ...before, version })),
    ).toThrow(
      `version ${version} is not supported (expected ${ARTIFACT_VERSION}) — regenerate it`,
    );
  });
});
