/**
 * GraphQL source (PROTECTED): the source-rule zod refinements (§3), the ported
 * document generator, injection safety, and graphql==sparql PackEntity shape
 * parity — all against the example graph's bakery, compiled through the same kernel
 * as every pack.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KITCHEN_TTL } from "../../testing/fixtures/packs/kitchen.js";
import { RECIPE_PREFIXES } from "../../testing/fixtures/packs/recipe.js";
import { buildFixtureRuntime } from "../../testing/helpers/packRuntime.js";
import type { PragmaRuntime, StoreSession } from "../runtime/types.js";
import { compilePack } from "./compile.js";
import { buildLookupDocument } from "./graphql/buildLookupDocument.js";
import { fetchGraphqlLookup } from "./graphql/fetchGraphqlLookup.js";
import type { LookupOutput } from "./resolveEntity.js";
import { parsePackDefinition } from "./schema.js";
import type { PackDefinition, PackLookup } from "./types.js";
import { distributionSource } from "./types.js";
import { verbKey } from "./uniqueness.js";

const EX = "https://example.com/recipes#";

/** A graphql-sourced bake pack over the Bake interface (nested + scoped). */
const GBAKE: PackDefinition = {
  noun: "gbake",
  lookup: {
    source: "graphql",
    by: "ex:bakeName",
    types: ["ex:Bread", "ex:Cake", "ex:Filling"],
    graphqlType: "Bake",
    fields: [
      { name: "blurb", property: "ex:blurb" },
      { name: "oven", property: "ex:oven" },
    ],
    sections: [
      {
        name: "shape",
        property: "ex:shape",
        kind: "code",
        level: "detailed",
      },
    ],
    expand: [
      {
        name: "ingredientGroups",
        relation: "ex:hasIngredientGroup",
        level: "detailed",
        select: [
          { name: "name", property: "ex:bakeName" },
          {
            name: "values",
            relation: "ex:hasIngredient",
            select: [{ name: "name", property: "ex:bakeName" }],
          },
        ],
      },
      {
        name: "fillings",
        relation: "ex:hasFilling",
        select: [
          { name: "bakeName", property: "ex:bakeName" },
          { name: "uri", property: "ex:bakeName", graphqlField: "uri" },
        ],
      },
    ],
    disclosure: { levels: ["summary", "detailed"], default: "detailed" },
  },
};

describe("source rule — zod refinements reject dual/ill-sourced lookups (PROTECTED)", () => {
  it("accepts a well-formed graphql lookup (round-trips)", () => {
    expect(parsePackDefinition(JSON.parse(JSON.stringify(GBAKE)), "t")).toEqual(
      GBAKE,
    );
  });

  it("rejects `type` and `types` together (mutually exclusive)", () => {
    expect(() =>
      parsePackDefinition(
        {
          noun: "x",
          lookup: {
            by: "ex:bakeName",
            type: "ex:Bread",
            types: ["ex:Cake"],
          },
        },
        "t",
      ),
    ).toThrow(/mutually exclusive/);
  });

  it("rejects a graphql lookup with no fragment target", () => {
    expect(() =>
      parsePackDefinition(
        { noun: "x", lookup: { source: "graphql", by: "ex:bakeName" } },
        "t",
      ),
    ).toThrow(/graphqlType/);
  });

  it("rejects a nested expand on a sparql lookup (single-hop only)", () => {
    expect(() =>
      parsePackDefinition(
        {
          noun: "x",
          lookup: {
            source: "sparql",
            by: "ex:bakeName",
            type: "ex:Bread",
            expand: [
              {
                name: "f",
                relation: "ex:hasIngredientGroup",
                select: [
                  {
                    name: "v",
                    relation: "ex:hasIngredient",
                    select: [{ name: "n", property: "ex:bakeName" }],
                  },
                ],
              },
            ],
          },
        },
        "t",
      ),
    ).toThrow(/single-hop|graphql/i);
  });

  it("accepts a SPARQL-lane expand inside a graphql lookup", () => {
    // The two lanes are not interchangeable and a lookup can need both:
    // a nested expand only a document can make, beside a table whose columns
    // the compiled schema has no field for. So the lane is per-expand, and the
    // rules that follow are about the lane that will actually resolve it.
    const definition = {
      noun: "x",
      lookup: {
        source: "graphql",
        by: "ex:bakeName",
        type: "ex:Bread",
        graphqlType: "Bread",
        expand: [
          {
            name: "t",
            relation: "ex:hasPairing",
            source: "sparql",
            orderBy: ["moment"],
            note: "How to read the rows.",
            select: [
              { name: "drink", property: "ex:pairsWith/rdfs:label" },
              {
                name: "via",
                property: "ex:viaBake/ex:bakeName",
                blankWhenSelf: true,
              },
              { name: "moment", property: "ex:moment" },
            ],
          },
        ],
      },
    };
    expect(
      parsePackDefinition(JSON.parse(JSON.stringify(definition)), "t"),
    ).toEqual(definition);
  });

  it("rejects a nested expand on a SPARQL-lane expand of a graphql lookup", () => {
    // The single-hop rule follows the EXPAND's lane, not the lookup's — it
    // used to read the lookup's, so an expand that opted out of the document
    // could still declare a second hop no sub-SELECT can make.
    expect(() =>
      parsePackDefinition(
        {
          noun: "x",
          lookup: {
            source: "graphql",
            by: "ex:bakeName",
            type: "ex:Bread",
            graphqlType: "Bread",
            expand: [
              {
                name: "f",
                relation: "ex:hasIngredientGroup",
                source: "sparql",
                select: [
                  {
                    name: "v",
                    relation: "ex:hasIngredient",
                    select: [{ name: "n", property: "ex:bakeName" }],
                  },
                ],
              },
            ],
          },
        },
        "t",
      ),
    ).toThrow(/single-hop|graphql/i);
  });

  it("rejects orderBy and blankWhenSelf on a lane that cannot express them", () => {
    // A GraphQL collection's order is the schema's and a document cannot
    // filter a cell against the entity's own name, so both are refused where
    // they are written rather than ignored at runtime — a silent no-op is how
    // a declaration that never applied survives review.
    const base = {
      noun: "x",
      lookup: {
        source: "graphql",
        by: "ex:bakeName",
        type: "ex:Bread",
        graphqlType: "Bread",
      },
    };
    expect(() =>
      parsePackDefinition(
        {
          ...base,
          lookup: {
            ...base.lookup,
            expand: [
              {
                name: "t",
                relation: "ex:hasPairing",
                orderBy: ["moment"],
                select: [{ name: "moment", property: "ex:moment" }],
              },
            ],
          },
        },
        "t",
      ),
    ).toThrow(/orderBy/);
    expect(() =>
      parsePackDefinition(
        {
          ...base,
          lookup: {
            ...base.lookup,
            expand: [
              {
                name: "t",
                relation: "ex:hasPairing",
                select: [
                  { name: "via", property: "ex:viaBake", blankWhenSelf: true },
                ],
              },
            ],
          },
        },
        "t",
      ),
    ).toThrow(/blankWhenSelf/);
  });

  it("rejects an orderBy naming a field the select does not declare", () => {
    // It would order by an unbound variable, which SPARQL permits and which
    // orders by nothing at all — the rows would come back in the store's order
    // with a declaration claiming otherwise.
    expect(() =>
      parsePackDefinition(
        {
          noun: "x",
          lookup: {
            by: "ex:bakeName",
            type: "ex:Bread",
            expand: [
              {
                name: "t",
                relation: "ex:hasPairing",
                orderBy: ["rank"],
                select: [{ name: "moment", property: "ex:moment" }],
              },
            ],
          },
        },
        "t",
      ),
    ).toThrow(/orders by "rank"/);
  });

  it("rejects a graphql field addressed by a property path", () => {
    expect(() =>
      parsePackDefinition(
        {
          noun: "x",
          lookup: {
            source: "graphql",
            by: "ex:bakeName",
            type: "ex:Bread",
            graphqlType: "Bread",
            fields: [{ name: "c", property: "ex:a/ex:b" }],
          },
        },
        "t",
      ),
    ).toThrow(/property path/);
  });
});

describe("GraphQL engine — against the compiled fixture schema (PROTECTED)", () => {
  let rt: PragmaRuntime;
  let schema: StoreSession["schema"];

  beforeAll(async () => {
    ({ rt } = await buildFixtureRuntime({
      ttl: KITCHEN_TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "detailed",
    }));
    schema = (await rt.store.get()).schema;
  });

  afterAll(async () => {
    (await rt.store.get()).store.dispose();
  });

  const lookup = GBAKE.lookup as PackLookup;

  /** The fixture runtime with its GraphQL executor replaced by a canned answer. */
  const answering = (answer: unknown): PragmaRuntime =>
    ({
      ...rt,
      query: { ...rt.query, graphql: async () => answer },
    }) as PragmaRuntime;
  const fetchWith = (answer: unknown) =>
    fetchGraphqlLookup(
      answering(answer),
      lookup,
      `${EX}x`,
      "X",
      "t",
      RECIPE_PREFIXES,
    );

  it("an execution error recovers to the namespace list, in both spellings", async () => {
    await expect(
      fetchWith({ errors: [{ message: "boom" }] }),
    ).rejects.toMatchObject({
      code: "STORE_UNAVAILABLE",
      recovery: {
        cli: "recipes ontology list",
        mcp: { tool: "ontology_list", params: {} },
      },
    });
  });

  it("a resolved IRI with no typed node recovers to inspecting THAT entity", async () => {
    await expect(fetchWith({ data: { node: null } })).rejects.toMatchObject({
      code: "ENTITY_NOT_FOUND",
      recovery: {
        cli: `recipes graph inspect '${EX}x'`,
        mcp: {
          tool: "graph_inspect",
          params: { uri: `${EX}x` },
        },
      },
    });
  });

  it("generates one document with derived names, Relay envelopes, subtype scoping", () => {
    const plan = buildLookupDocument(lookup, schema, "t");
    expect(plan.source).toContain("query PackLookup($uri: ID!)");
    expect(plan.source).toContain("... on Bake");
    expect(plan.source).toContain("oven { uri }");
    expect(plan.source).toMatch(
      /ingredientGroups\(first: \d+\) \{ edges \{ node \{/,
    );
    expect(plan.source).toMatch(/values: ingredients\(first: \d+\)/);
    expect(plan.source).toMatch(
      /\.\.\. on Bread \{ fillings\(first: \d+\) \{ edges \{ node \{ bakeName uri \} \} \} \}/,
    );
  });

  it("drops level-gated selections below their level (fetch-gating)", () => {
    const plan = buildLookupDocument(lookup, schema, "t", "summary");
    expect(plan.source).not.toContain("shape");
    expect(plan.source).not.toContain("ingredientGroups");
    expect(plan.source).toContain("blurb");
  });

  it("honors and validates the graphqlField escape hatch", () => {
    const plan = buildLookupDocument(
      {
        source: "graphql",
        by: "ex:bakeName",
        graphqlType: "Bread",
        fields: [
          { name: "teaser", property: "ex:none", graphqlField: "blurb" },
        ],
      },
      schema,
      "t",
    );
    expect(plan.source).toContain("teaser: blurb");
    expect(() =>
      buildLookupDocument(
        {
          source: "graphql",
          by: "ex:bakeName",
          graphqlType: "Bread",
          fields: [{ name: "x", property: "ex:x", graphqlField: "notAField" }],
        },
        schema,
        "t",
      ),
    ).toThrow(/notAField/);
  });

  it("omits a derived property that maps onto no field (OPTIONAL parity)", () => {
    const plan = buildLookupDocument(
      {
        source: "graphql",
        by: "ex:bakeName",
        graphqlType: "Bread",
        fields: [
          { name: "blurb", property: "ex:blurb" },
          { name: "ghost", property: "ex:definitelyNotAProperty" },
        ],
      },
      schema,
      "t",
    );
    expect(plan.source).toContain("blurb");
    expect(plan.source).not.toContain("ghost");
    expect(plan.projections.map((p) => p.name)).toEqual(["blurb"]);
  });

  it("rejects cardinality mismatches and an unknown fragment", () => {
    expect(() =>
      buildLookupDocument(
        {
          source: "graphql",
          by: "ex:bakeName",
          graphqlType: "Bread",
          fields: [{ name: "f", property: "ex:hasIngredientGroup" }],
        },
        schema,
        "t",
      ),
    ).toThrow(/expand/);
    expect(() =>
      buildLookupDocument(
        {
          source: "graphql",
          by: "ex:bakeName",
          graphqlType: "Bread",
          expand: [
            {
              name: "t",
              relation: "ex:oven",
              select: [{ name: "n", property: "ex:bakeName" }],
            },
          ],
        },
        schema,
        "t",
      ),
    ).toThrow(/singular/);
    expect(() =>
      buildLookupDocument(
        { source: "graphql", by: "ex:bakeName", graphqlType: "Nonesuch" },
        schema,
        "t",
      ),
    ).toThrow(/Nonesuch/);
  });
});

describe("GraphQL lookup end to end + shape parity with SPARQL (PROTECTED)", () => {
  let rt: PragmaRuntime;

  beforeAll(async () => {
    ({ rt } = await buildFixtureRuntime({
      ttl: KITCHEN_TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "detailed",
    }));
  });

  afterAll(async () => {
    (await rt.store.get()).store.dispose();
  });

  const lookupVia = (definition: PackDefinition, name: string) => {
    const verb = compilePack(
      definition,
      distributionSource("t"),
      RECIPE_PREFIXES,
    ).find((v) => verbKey(v.path) === `${definition.noun} lookup`);
    if (!verb) throw new Error("no lookup verb");
    return verb.run({ name: [name] }, rt) as Promise<LookupOutput>;
  };

  it("resolves the nested inverse-union and subtype-scoped identity fields", async () => {
    const out = await lookupVia(GBAKE, "Sourdough");
    expect(out.errors).toEqual([]);
    const entity = out.results.at(0) as Record<string, unknown>;
    expect(entity.uri).toBe(`${EX}sourdough`);
    expect(entity.blurb).toBe(
      "A slow loaf with an open crumb and a dark crust.",
    );
    expect(entity.oven).toBe(`${EX}stone`);
    const families = entity.ingredientGroups as {
      name: string;
      values: string[];
    }[];
    expect(families.map((f) => f.name).sort()).toEqual(["flour", "seeds"]);
    const flour = families.find((f) => f.name === "flour");
    expect(flour?.values.sort()).toEqual(["rye", "wheat"]);
    expect(entity.fillings).toEqual([
      { bakeName: "Walnut Filling", uri: `${EX}sourdough.walnut` },
    ]);
  });

  it("matches names case-insensitively via the SPARQL resolve", async () => {
    const out = await lookupVia(GBAKE, "sOURdough");
    expect((out.results.at(0) as Record<string, unknown>).name).toBe(
      "Sourdough",
    );
  });

  it("produces a PackEntity shape-identical to the SPARQL path (single-hop)", async () => {
    const commonExpand = {
      name: "traits",
      relation: "ex:hasTrait",
      select: [{ name: "name", property: "ex:bakeName" }],
    };
    const graphqlPack: PackDefinition = {
      noun: "gc",
      lookup: {
        source: "graphql",
        by: "ex:bakeName",
        type: "ex:Bread",
        graphqlType: "Bread",
        fields: [
          { name: "blurb", property: "ex:blurb" },
          { name: "oven", property: "ex:oven" },
        ],
        expand: [commonExpand],
      },
    };
    const sparqlPack: PackDefinition = {
      noun: "sc",
      lookup: {
        source: "sparql",
        by: "ex:bakeName",
        type: "ex:Bread",
        fields: [
          { name: "blurb", property: "ex:blurb" },
          { name: "oven", property: "ex:oven" },
        ],
        expand: [commonExpand],
      },
    };
    const viaGraphql = (await lookupVia(graphqlPack, "Sourdough")).results.at(
      0,
    );
    const viaSparql = (await lookupVia(sparqlPack, "Sourdough")).results.at(0);
    expect(viaGraphql).toEqual(viaSparql);
    expect(viaGraphql).toEqual({
      uri: `${EX}sourdough`,
      name: "Sourdough",
      blurb: "A slow loaf with an open crumb and a dark crust.",
      oven: `${EX}stone`,
      traits: [{ name: "scored" }],
    });
  });

  it("escapes an injection-shaped name in the resolve (no crash, clean miss)", async () => {
    // The `"` and `#` are escaped into the SPARQL literal, so the query stays
    // valid and simply matches nothing — a clean ENTITY_NOT_FOUND, not a crash.
    await expect(lookupVia(GBAKE, 'Sourdough" } INJECT #')).rejects.toThrow(
      /not found/i,
    );
  });
});
