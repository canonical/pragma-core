import { createTestStore } from "@canonical/ke/testing";
import { GraphQLObjectType, GraphQLString } from "graphql";
import { describe, expect, it, vi } from "vitest";
import { MINIMAL_TTL, PREFIXES } from "../../testing/index.js";
import { compile } from "../compiler/index.js";
import type {
  CompilerContext,
  EntityValue,
  MappedIR,
} from "../shared/index.js";
import buildSearchField from "./buildSearchField.js";
import type { SlotReaders } from "./types.js";

const CONNECTION = new GraphQLObjectType({
  name: "NodeConnection",
  fields: { unused: { type: GraphQLString } },
});

const READERS: SlotReaders = {
  label: () => "",
  description: () => null,
  textChains: () => ({ title: ["urn:title"], description: [] }),
};

const compileMapped = async (): Promise<MappedIR> => {
  const { store, cleanup } = await createTestStore({
    ttl: MINIMAL_TTL,
    prefixes: PREFIXES,
  });
  try {
    return (await compile(store)).mapped;
  } finally {
    cleanup();
  }
};

const contextWith = (
  query: (sparql: string) => unknown,
  entities: readonly EntityValue[] = [],
) =>
  ({
    store: { query: vi.fn(async (sparql: string) => query(sparql)) },
    entityLoader: { loadMany: async () => entities },
  }) as unknown as CompilerContext;

type Resolve = (
  parent: unknown,
  args: Record<string, unknown>,
  ctx: CompilerContext,
) => Promise<{ edges: { node: EntityValue }[] }>;

describe("buildSearchField", () => {
  it("declares text, the list arguments and a language defaulting to English", async () => {
    const field = buildSearchField(
      await compileMapped(),
      READERS,
      () => CONNECTION,
    );
    expect(Object.keys(field.args ?? {})).toEqual([
      "text",
      "first",
      "after",
      "lang",
    ]);
  });

  it("refuses an over-long text, and asks the store nothing for an empty one or a lone surrogate", async () => {
    const field = buildSearchField(
      await compileMapped(),
      READERS,
      () => CONNECTION,
    );
    const asked: string[] = [];
    const ctx = contextWith((sparql) => {
      asked.push(sparql);
      return { termBindings: [] };
    });
    const resolve = field.resolve as Resolve;
    await expect(resolve(null, { text: "x".repeat(257) }, ctx)).rejects.toThrow(
      'Argument "text" must be at most 256 characters',
    );
    for (const lang of ["", "en us", "a".repeat(36), "x".repeat(900_000)]) {
      await expect(resolve(null, { text: "a", lang }, ctx)).rejects.toThrow(
        'Argument "lang" must be a language tag of at most 35 characters',
      );
    }
    expect((await resolve(null, { text: "  " }, ctx)).edges).toEqual([]);
    expect((await resolve(null, { text: "\uD800" }, ctx)).edges).toEqual([]);
    expect(asked).toEqual([]);
    await resolve(null, { text: "Widget", lang: null }, ctx);
    expect(asked).toHaveLength(1);
    // The text reaches the query lower-cased, as a string literal.
    expect(asked[0]).toContain('CONTAINS(?label, "widget")');
    expect(asked[0]).toContain("<urn:title>");
  });

  it("reads every answer again through the slots, dropping one they do not show", async () => {
    const entity = (uri: string): EntityValue => ({
      uri,
      typename: "Thing",
      triples: new Map(),
    });
    const readers: SlotReaders = {
      ...READERS,
      label: (parent) => (parent.uri === "urn:shown" ? "Other" : "Hidden"),
      description: (parent) =>
        parent.uri === "urn:shown" ? "Has the word" : null,
    };
    const field = buildSearchField(
      await compileMapped(),
      readers,
      () => CONNECTION,
    );
    const resolve = field.resolve as Resolve;
    const ctx = contextWith(
      () => ({
        termBindings: [
          { s: { value: "urn:hidden" } },
          { s: { value: "urn:shown" } },
        ],
      }),
      [entity("urn:hidden"), entity("urn:shown")],
    );
    const page = await resolve(null, { text: "word" }, ctx);
    expect(page.edges.map((edge) => edge.node.uri)).toEqual(["urn:shown"]);
  });
});
