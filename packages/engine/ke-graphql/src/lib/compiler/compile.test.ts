import { createTestStore } from "@canonical/ke/testing";
import {
  __Type,
  GraphQLEnumType,
  GraphQLFloat,
  GraphQLInputObjectType,
  GraphQLInt,
  GraphQLInterfaceType,
  GraphQLList,
  GraphQLObjectType,
  GraphQLScalarType,
  GraphQLString,
  GraphQLUnionType,
  graphql,
} from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import { assertData, MINIMAL_TTL, PREFIXES } from "../../testing/index.js";
import { type EntityValue, GRAPHQL } from "../shared/index.js";
import CompilationError from "./CompilationError.js";
import compile from "./compile.js";

let cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups) {
    cleanup();
  }
  cleanups = [];
});

const boot = async (ttl: string = MINIMAL_TTL) => {
  const { store, cleanup } = await createTestStore({ ttl, prefixes: PREFIXES });
  cleanups.push(cleanup);
  return store;
};

describe("compile", () => {
  it("returns a schema, its SDL and a context that answer over the store", async () => {
    const store = await boot();
    const compiled = await compile(store);

    expect(compiled.schema.getType("Thing")).toBeDefined();
    expect(compiled.sdl).toContain("type Thing implements Node");
    expect(compiled.nameMap.toGraphQL("http://example.org/Thing")).toBe(
      "Thing",
    );
    const result = await graphql({
      schema: compiled.schema,
      source: `{ thing(uri: "ex:widget") { name } }`,
      contextValue: compiled.createContext(store),
    });
    assertData(result);
    expect((result.data.thing as { name: string }).name).toBe("Widget");
  });

  it("states the schema options it used, and prints the same schema when each default is given", async () => {
    const store = await boot();
    const compiled = await compile(store, { provider: "library" });

    expect(compiled.schemaOptions).toEqual({
      mappings: {},
      relay: true,
      incremental: false,
      nonNullOverrides: {},
      mode: "annotated",
      prefixing: "none",
      validationReport: true,
      provider: "library",
      revision: "0",
      standardVocabFields: {},
    });
    expect((await compile(store, compiled.schemaOptions)).sdl).toBe(
      compiled.sdl,
    );
  });

  it("gives the definition of each field its extensions add, by its schema coordinate, the fields of a type in the order they are given", async () => {
    const field = { type: GraphQLString, resolve: () => "" };
    const compiled = await compile(await boot(), {
      extensions: (types) => ({
        Thing: {
          shout: {
            ...field,
            description: "The name, loud.",
            args: { times: { type: GraphQLInt, default: { value: 2 } } },
            deprecationReason: "Too loud.",
          },
          echo: field,
        },
        Query: {
          first: { type: types.type("Thing") as GraphQLObjectType },
        },
      }),
    });

    expect(compiled.extensionDefinitions).toEqual({
      "Query.first": "first: Thing",
      "Thing.echo": "echo: String",
      "Thing.shout":
        '"""The name, loud."""\nshout(times: Int = 2): String @deprecated(reason: "Too loud.")',
    });
    expect(Object.keys(compiled.extensionDefinitions)).toEqual([
      "Query.first",
      "Thing.shout",
      "Thing.echo",
    ]);
  });

  it("gives no definition when it is given no extension, or one that adds no field", async () => {
    const store = await boot();

    expect((await compile(store)).extensionDefinitions).toEqual({});
    expect(
      (await compile(store, { extensions: { Thing: {} } }))
        .extensionDefinitions,
    ).toEqual({});
  });

  it("gives the definition of each type its extensions bring, one that only another such type refers to as well", async () => {
    const named = new GraphQLInterfaceType({
      name: "Named",
      fields: { label: { type: GraphQLString } },
    });
    const inner = new GraphQLObjectType({
      name: "Inner",
      description: "Within.",
      interfaces: [named],
      fields: { label: { type: GraphQLString } },
    });
    const tone = new GraphQLEnumType({ name: "Tone", values: { LOUD: {} } });
    const extra: GraphQLObjectType = new GraphQLObjectType({
      name: "Extra",
      fields: () => ({
        inner: { type: inner },
        self: { type: extra },
        toned: { type: GraphQLString, args: { tone: { type: tone } } },
      }),
    });
    const filter = new GraphQLInputObjectType({
      name: "Filter",
      fields: { prefix: { type: GraphQLString } },
    });
    const stamp = new GraphQLScalarType({
      name: "Stamp",
      description: "A time.",
      specifiedByURL: "https://example.org/stamp",
    });

    const compiled = await compile(await boot(), {
      extensions: {
        Query: {
          extras: {
            type: new GraphQLList(extra),
            args: { filter: { type: filter } },
          },
          either: {
            type: new GraphQLUnionType({ name: "Either", types: [extra] }),
          },
          stamp: { type: stamp },
        },
      },
    });

    expect(compiled.extensionDefinitions).toEqual({
      Either: "union Either = Extra",
      Extra:
        "type Extra {\n  inner: Inner\n  self: Extra\n  toned(tone: Tone): String\n}",
      Filter: "input Filter {\n  prefix: String\n}",
      Inner: '"""Within."""\ntype Inner implements Named {\n  label: String\n}',
      Named: "interface Named {\n  label: String\n}",
      "Query.either": "either: Either",
      "Query.extras": "extras(filter: Filter): [Extra]",
      "Query.stamp": "stamp: Stamp",
      Stamp:
        '"""A time."""\nscalar Stamp @specifiedBy(url: "https://example.org/stamp")',
      Tone: "enum Tone {\n  LOUD\n}",
    });
    expect(Object.keys(compiled.extensionDefinitions)).toEqual([
      "Query.extras",
      "Query.either",
      "Query.stamp",
      "Either",
      "Extra",
      "Filter",
      "Inner",
      "Named",
      "Stamp",
      "Tone",
    ]);
  });

  it("gives no definition for a type of the schema itself that an extension refers to", async () => {
    const compiled = await compile(await boot(), {
      extensions: ({ type, iface }) => {
        const thing = type("Thing") as GraphQLObjectType;
        return {
          Query: {
            first: { type: thing },
            any: { type: iface("Node") as GraphQLInterfaceType },
            wrapped: {
              type: new GraphQLObjectType({
                name: "Wrapped",
                fields: { thing: { type: thing } },
              }),
            },
          },
        };
      },
    });

    expect(compiled.extensionDefinitions).toEqual({
      "Query.any": "any: Node",
      "Query.first": "first: Thing",
      "Query.wrapped": "wrapped: Wrapped",
      Wrapped: "type Wrapped {\n  thing: Thing\n}",
    });
  });

  it("gives no definition for a type of graphql itself that an extension refers to", async () => {
    const compiled = await compile(await boot(), {
      extensions: {
        Query: { self: { type: __Type }, ratio: { type: GraphQLFloat } },
      },
    });

    expect(compiled.extensionDefinitions).toEqual({
      "Query.self": "self: __Type",
      "Query.ratio": "ratio: Float",
    });
  });

  it("gives the definition of a field whose description holds what no SDL document may", async () => {
    const compiled = await compile(await boot(), {
      extensions: {
        Query: {
          odd: { type: GraphQLString, description: "half \uD800 a pair" },
        },
      },
    });

    expect(compiled.extensionDefinitions).toEqual({
      "Query.odd": '"""half \uD800 a pair"""\nodd: String',
    });
  });

  it("gives extension definitions that cannot be written to", async () => {
    const store = await boot();
    const extended = await compile(store, {
      extensions: { Query: { motto: { type: GraphQLString } } },
    });

    for (const compiled of [extended, await compile(store)]) {
      expect(() => {
        (compiled.extensionDefinitions as Record<string, string>).Extra = "";
      }).toThrow(TypeError);
    }
  });

  it("adds extension fields given as an object to a type and to Query", async () => {
    const store = await boot();
    const compiled = await compile(store, {
      extensions: {
        Thing: {
          shout: {
            type: GraphQLString,
            resolve: (source: EntityValue) => `${source.uri}!`,
          },
        },
        Query: {
          hello: { type: GraphQLString, resolve: () => "world" },
        },
      },
    });

    const result = await graphql({
      schema: compiled.schema,
      source: `{ hello thing(uri: "ex:widget") { shout } }`,
      contextValue: compiled.createContext(store),
    });

    expect(result.errors).toBeUndefined();
    assertData(result);
    expect(result.data.hello).toBe("world");
    expect((result.data.thing as { shout: string }).shout).toBe(
      "http://example.org/widget!",
    );
  });

  it("hands the generated types to extensions given as a function", async () => {
    const store = await boot();
    const compiled = await compile(store, {
      extensions: (types) => ({
        Query: {
          firstThing: {
            type: types.type("Thing") as NonNullable<
              ReturnType<typeof types.type>
            >,
            resolve: async (_source, _args, ctx) => {
              const uris = await ctx.listLoader.load(
                "http://example.org/Thing",
              );
              return uris[0] ? ctx.entityLoader.load(uris[0]) : null;
            },
          },
        },
      }),
    });

    const result = await graphql({
      schema: compiled.schema,
      source: `{ firstThing { name } }`,
      contextValue: compiled.createContext(store),
    });

    expect(result.errors).toBeUndefined();
    assertData(result);
    expect((result.data.firstThing as { name: string }).name).toBe("Widget");
  });

  it("rejects an extension on a type the schema does not have, naming C001", async () => {
    const store = await boot();

    const failure = await compile(store, {
      extensions: { NoSuchType: { x: { type: GraphQLString } } },
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CompilationError);
    expect(
      (failure as CompilationError).diagnostics.map((d) => d.code),
    ).toContain("C001");
  });

  it("answers a standard-vocabulary field under the name it was asked for", async () => {
    const store = await boot(`${MINIMAL_TTL}
      <http://example.org/widget> <http://www.w3.org/2000/01/rdf-schema#label> "The Widget"@en .
    `);
    const compiled = await compile(store, {
      standardVocabFields: {
        Thing: { "http://www.w3.org/2000/01/rdf-schema#label": "label" },
      },
    });

    const result = await graphql({
      schema: compiled.schema,
      source: `{ thing(uri: "ex:widget") { label name _meta { label } } }`,
      contextValue: compiled.createContext(store),
    });

    expect(result.errors).toBeUndefined();
    expect(result.data?.thing).toEqual({
      label: "The Widget",
      name: "Widget",
      _meta: { label: "The Widget" },
    });
  });

  it("rejects two graphql:name values for one class, naming A001", async () => {
    const store = await boot(`${MINIMAL_TTL}
<http://example.org/Thing> <${GRAPHQL}name> "Alpha" , "Beta" .
`);

    const failure = await compile(store).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(CompilationError);
    expect(
      (failure as CompilationError).diagnostics.map((d) => d.code),
    ).toContain("A001");
  });

  it.each(["constructor", "toString", "valueOf", "hasOwnProperty"])(
    "compiles a class named %s, as a member of every object is",
    async (name) => {
      const store = await boot(
        MINIMAL_TTL.replaceAll("ex:Thing", `ex:${name}`),
      );

      const compiled = await compile(store);

      expect(compiled.sdl).toContain(`type ${name} implements Node`);
    },
  );
});
