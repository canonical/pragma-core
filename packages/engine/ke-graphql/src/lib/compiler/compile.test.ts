import { createTestStore } from "@canonical/ke/testing";
import { GraphQLString, graphql } from "graphql";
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
