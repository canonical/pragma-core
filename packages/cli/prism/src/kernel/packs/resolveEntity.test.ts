/**
 * Lookup ADDRESSING (PROTECTED): which argument shapes a pack lookup accepts,
 * and whether the answer is the same twice.
 *
 * A lookup's `<name...>` positional is documented — in the generated reference,
 * in the MCP tool schema, and by shell completion, which offers prefixed IRIs
 * and nothing else — as accepting a name, a prefixed name, an absolute IRI, or
 * a glob. These assert that the resolver honours the shape it is handed rather
 * than the source its pack declares, that an entity is addressable by IRI even
 * when it carries no `by` value, that a name reaches its entity through the
 * whitespace either side may be padded with, and that an ambiguous name answers
 * with the same entity on every store and every machine — while NAMING the ones
 * it did not answer with.
 *
 * That last clause is a REVERSAL, signed off by the owner. It used to read "an
 * ambiguous name resolves to the SAME entity every time", and the suite proved
 * it: a total `ORDER BY` under a `LIMIT 1` does make the answer reproducible.
 * It just made it reproducibly SILENT — `block lookup button` answered with
 * Launchpad's Button on every machine, because `apps_launchpad…` sorts before
 * `global…`, and nothing in the payload said the global one existed. The arity
 * is unchanged and deliberately so; what the old assertions took for the whole
 * property, determinism, was only half of it.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BAKERY_AMBIGUOUS_TTL } from "../../testing/fixtures/example/bakery.js";
import { KITCHEN_TTL } from "../../testing/fixtures/packs/kitchen.js";
import { RECIPE_PREFIXES } from "../../testing/fixtures/packs/recipe.js";
import { buildFixtureRuntime } from "../../testing/helpers/packRuntime.js";
import type { PragmaRuntime } from "../runtime/types.js";
import { compilePack } from "./compile.js";
import { lookupFormatters, lookupOptions } from "./renderPack.js";
import { GLOB_EXPANSION_CAP, type LookupOutput } from "./resolveEntity.js";
import type { PackDefinition, PackLookup } from "./types.js";
import { distributionSource } from "./types.js";
import { verbKey } from "./uniqueness.js";

const EX = "https://example.com/recipes#";

/** A graphql-sourced pack over an interface. */
const GQL: PackDefinition = {
  noun: "gbake",
  lookup: {
    source: "graphql",
    by: "ex:bakeName",
    types: ["ex:Bread", "ex:Cake", "ex:Filling"],
    graphqlType: "Bake",
    fields: [{ name: "blurb", property: "ex:blurb" }],
  },
};

/** A sparql-sourced pack over one class. */
const SPQ: PackDefinition = {
  noun: "sbake",
  lookup: {
    source: "sparql",
    by: "ex:bakeName",
    type: "ex:Bread",
    fields: [{ name: "blurb", property: "ex:blurb" }],
  },
};

describe("pack lookup addressing (PROTECTED)", () => {
  let rt: PragmaRuntime;

  beforeAll(async () => {
    ({ rt } = await buildFixtureRuntime({
      ttl: KITCHEN_TTL + BAKERY_AMBIGUOUS_TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "detailed",
    }));
  });

  afterAll(async () => {
    (await rt.store.get()).store.dispose();
  });

  const lookupVia = (
    definition: PackDefinition,
    ...name: string[]
  ): Promise<LookupOutput> => {
    const verb = compilePack(
      definition,
      distributionSource("t"),
      RECIPE_PREFIXES,
    ).find((v) => verbKey(v.path) === `${definition.noun} lookup`);
    if (!verb) throw new Error("no lookup verb");
    return verb.run({ name }, rt) as Promise<LookupOutput>;
  };

  const lookupNoticeVia = (
    definition: PackDefinition,
    out: LookupOutput,
  ): string | undefined =>
    lookupFormatters(definition.lookup as PackLookup, RECIPE_PREFIXES).notice?.(
      out,
    );

  const uris = (out: LookupOutput): string[] =>
    out.results.map((entity) => String(entity.uri));

  describe("an IRI addresses an entity on EVERY pack, not just sparql ones", () => {
    it("resolves a prefixed name on a graphql-sourced pack", async () => {
      const out = await lookupVia(GQL, "ex:sourdough");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}sourdough`]);
    });

    it("resolves an absolute IRI on a graphql-sourced pack", async () => {
      const out = await lookupVia(GQL, `${EX}focaccia`);
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}focaccia`]);
    });

    it("still resolves a plain name on a graphql-sourced pack", async () => {
      const out = await lookupVia(GQL, "Focaccia");
      expect(uris(out)).toEqual([`${EX}focaccia`]);
    });

    it("reports an IRI that names nothing as a clean miss", async () => {
      await expect(lookupVia(GQL, "ex:nosuchbake")).rejects.toMatchObject({
        code: "ENTITY_NOT_FOUND",
      });
    });
  });

  describe("an IRI addresses an entity that carries no `by` value", () => {
    it("resolves it on the sparql path", async () => {
      const out = await lookupVia(SPQ, "ex:nameless.loaf");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}nameless.loaf`]);
      expect(out.results.at(0)?.blurb).toBe(
        "Carries no ex:bakeName; addressable only by IRI.",
      );
    });

    it("resolves it on the graphql path", async () => {
      const out = await lookupVia(GQL, "ex:nameless.loaf");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}nameless.loaf`]);
    });

    it("titles it with the prefixed IRI it was addressed by", () => {
      const options = lookupOptions(SPQ.lookup as PackLookup, RECIPE_PREFIXES);
      expect(options.title({ uri: `${EX}nameless.loaf` })).toBe(
        "ex:nameless.loaf",
      );
    });
  });

  describe("a name resolves through the whitespace the graph carries", () => {
    // `ex:padded.baguette` is named "Baguette " in the fixture, the way names
    // copied out of a source document arrive — the transform that reads the source document keeps the
    // cell's trailing space. That padding is not part of the name: no surface
    // prints it and no user can type it on purpose, so a resolve it can defeat
    // is broken for every one of those entities.
    it("resolves a padded name by the name a user can type", async () => {
      const out = await lookupVia(SPQ, "Baguette");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}padded.baguette`]);
    });

    it("resolves it on the graphql path too, where the resolve is the same SPARQL", async () => {
      const out = await lookupVia(GQL, "Baguette");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}padded.baguette`]);
    });

    it("trims the ARGUMENT as well, so a pasted name reaches a clean entity", async () => {
      // The other direction, and the reason both sides are trimmed rather than
      // just `?name`: a name copied out of a table cell arrives padded, and
      // Focaccia's own name is not.
      const out = await lookupVia(SPQ, "  Focaccia\t");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}focaccia`]);
    });

    it("still folds case while it folds the padding", async () => {
      expect(uris(await lookupVia(SPQ, "baguette"))).toEqual([
        `${EX}padded.baguette`,
      ]);
    });

    it("keeps the entity's own name LITERAL in the answer", async () => {
      // The trim is a matching rule, not a rendering one. What the graph holds
      // is what a reader is shown, so the upstream correction to the transform
      // is visible when it lands instead of being papered over here.
      const out = await lookupVia(SPQ, "Baguette");
      expect(out.results.at(0)?.name).toBe("Baguette ");
    });

    it("suggests it by its literal name on a genuine typo", async () => {
      // A real miss still names the padded candidate exactly as the graph holds
      // it — the trim decides what MATCHES and changes nothing about what a
      // reader is shown. What can no longer happen is the reported
      // `Did you mean? - Baguette` whose only difference from the query was the
      // padding: that case resolves now, and the suggester's own refusal to
      // restate a query is asserted in `project/cli/suggest.test.ts`.
      const reason = await lookupVia(SPQ, "Bagutte").catch(
        (error: unknown) => error,
      );
      expect(reason).toMatchObject({ code: "ENTITY_NOT_FOUND" });
      expect((reason as { suggestions: string[] }).suggestions).toContain(
        "Baguette ",
      );
    });
  });

  describe("a glob expands over the population its own shape addresses", () => {
    it("expands an IRI-shaped glob on a sparql-sourced pack", async () => {
      const out = await lookupVia(SPQ, "ex:*.bun");
      expect(out.errors).toEqual([]);
      expect(uris(out).sort()).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("expands an IRI-shaped glob on a graphql-sourced pack", async () => {
      const out = await lookupVia(GQL, "ex:sourdough*");
      expect(out.errors).toEqual([]);
      expect(uris(out).sort()).toEqual([
        `${EX}sourdough`,
        `${EX}sourdough.walnut`,
      ]);
    });

    it("reaches an entity with no `by` value through an IRI glob", async () => {
      const out = await lookupVia(SPQ, "ex:nameless.*");
      expect(uris(out)).toEqual([`${EX}nameless.loaf`]);
    });

    it("still expands a name-shaped glob over names", async () => {
      const out = await lookupVia(SPQ, "Foc*");
      expect(uris(out)).toEqual([`${EX}focaccia`]);
    });

    it("expands an ABSOLUTE-IRI glob, not only the compact spelling", async () => {
      // An entity under a registered prefix has two legal spellings, and a
      // literal lookup honours both — so a glob that generalises one of them
      // must too. Expanding over the compact form alone made
      // `https://ds.canonical.com/but*` an EMPTY_RESULTS while the exact IRI
      // it generalises resolved fine.
      const out = await lookupVia(GQL, `${EX}sourdough*`);
      expect(out.errors).toEqual([]);
      expect(uris(out).sort()).toEqual([
        `${EX}sourdough`,
        `${EX}sourdough.walnut`,
      ]);
    });

    it("yields an entity ONCE when both its spellings match", async () => {
      // Reachable, not defensive: a glob counts as IRI-shaped if it contains
      // a colon, so `*:*bun` matches BOTH `ex:alpha.bun` and its absolute
      // twin. That is why the population is a spelling→entity map rather than
      // a flat list of both forms — a match under either spelling must render
      // one row, not two.
      const out = await lookupVia(SPQ, "*:*bun");
      expect(uris(out).sort()).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("reports an IRI-shaped glob that matches nothing", async () => {
      await expect(lookupVia(SPQ, "ex:nosuch*")).rejects.toMatchObject({
        code: "EMPTY_RESULTS",
      });
    });
  });

  describe("a glob with no prefix reads names AND IRI local names", () => {
    it("reaches an entity through its local name", async () => {
      // The recorded case: `*.component.meter` is a pattern over what every
      // list prints, and it matched nothing while names were the only thing a
      // prefix-less glob was tried against.
      const out = await lookupVia(SPQ, "*.baguette");
      expect(out.errors).toEqual([]);
      expect(uris(out)).toEqual([`${EX}padded.baguette`]);
    });

    it("reaches an entity that carries no name at all", async () => {
      expect(uris(await lookupVia(SPQ, "nameless.*"))).toEqual([
        `${EX}nameless.loaf`,
      ]);
    });

    it("answers ONCE for an entity both its name and its local name match", async () => {
      // `*bun` fits the name "Bun" and the local names `alpha.bun` and
      // `zeta.bun`. The name match already reaches both, so neither is looked
      // up a second time by IRI.
      const out = await lookupVia(SPQ, "*bun");
      expect(uris(out).sort()).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("does not make a bare local name an address", async () => {
      await expect(lookupVia(SPQ, "alpha.bun")).rejects.toMatchObject({
        code: "ENTITY_NOT_FOUND",
      });
    });
  });

  describe("a miss suggests the real thing", () => {
    const suggestionsFor = async (query: string): Promise<string[]> => {
      const reason = await lookupVia(SPQ, query).catch(
        (error: unknown) => error,
      );
      expect(reason).toMatchObject({ code: "ENTITY_NOT_FOUND" });
      return (reason as { suggestions: string[] }).suggestions;
    };

    it("answers a pasted local name with its prefixed IRI, then the name inside it", async () => {
      expect((await suggestionsFor("alpha.bun")).slice(0, 2)).toEqual([
        "ex:alpha.bun",
        "Bun",
      ]);
    });

    it("answers a mistyped local name with the prefixed IRI it was near", async () => {
      expect(await suggestionsFor("nameless.loaff")).toContain(
        "ex:nameless.loaf",
      );
    });

    it("every suggestion it prints resolves", async () => {
      const suggestions = await suggestionsFor("alpha.bun");
      const out = await lookupVia(SPQ, ...suggestions);
      expect(out.errors).toEqual([]);
    });

    it("keeps the five-suggestion cap", async () => {
      expect((await suggestionsFor("a")).length).toBeLessThanOrEqual(5);
    });
  });

  describe("an ambiguous name answers with EVERY entity it reaches", () => {
    // `ex:zeta.bun` is declared BEFORE `ex:alpha.bun` in the fixture, so the
    // store enumerates it first while IRI order puts `alpha` first. Neither of
    // these stories declares a ranking, so the order is the total `STR(?uri)`
    // it always was — what changed is that BOTH buns come back. Both paths,
    // because the resolve is generated SPARQL either way and only the field
    // fetch differs.
    it("answers with both, best first, on the sparql path", async () => {
      const out = await lookupVia(SPQ, "Bun");
      expect(uris(out)).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("answers with both, best first, on the graphql path", async () => {
      const out = await lookupVia(GQL, "Bun");
      expect(uris(out)).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("agrees with itself across repeated resolves", async () => {
      // Determinism was never the property in question — `LIMIT 1` over a total
      // order was already deterministic. It is pinned because the order now
      // carries the ranking's judgement, and an order that varied by store
      // would make the first result mean nothing.
      const runs = await Promise.all([
        lookupVia(SPQ, "Bun"),
        lookupVia(SPQ, "bun"),
        lookupVia(GQL, "BUN"),
      ]);
      expect(runs.map(uris)).toEqual([
        [`${EX}alpha.bun`, `${EX}zeta.bun`],
        [`${EX}alpha.bun`, `${EX}zeta.bun`],
        [`${EX}alpha.bun`, `${EX}zeta.bun`],
      ]);
    });

    it("answers with ONE entity for an unambiguous name", async () => {
      // The plural case costs the singular one nothing: a unique name still
      // returns an array of one, which is the payload it always had.
      const out = await lookupVia(GQL, "Focaccia");
      expect(uris(out)).toEqual([`${EX}focaccia`]);
    });

    it("answers with ONE entity for an IRI, even a shared name's IRI", async () => {
      // An IRI is one entity by construction, so the IRI form keeps its
      // `LIMIT 1`: there is nothing to rank and nothing else to reach.
      const out = await lookupVia(SPQ, "ex:zeta.bun");
      expect(uris(out)).toEqual([`${EX}zeta.bun`]);
    });

    it("reaches both entities when a GLOB expands onto the shared name", async () => {
      // The glob population is DISTINCT names, so "Bun" expands to ONE
      // candidate — a glob was never the escape a shared name needs. Live,
      // `block lookup 'Butt*'` listed Launchpad's Button and ButtonLink while
      // the global Button appeared nowhere. Now the shared name reaches both
      // through the glob for the same reason it does through a plain name.
      const out = await lookupVia(SPQ, "Bu*");
      expect(uris(out)).toEqual([`${EX}alpha.bun`, `${EX}zeta.bun`]);
    });

    it("adds no notice — the payload IS the address", async () => {
      // An earlier draft kept the arity and named the outranked IRIs in a
      // notice. With every entity returned there is nothing set aside to name,
      // and a sentence restating what the payload already carries is noise.
      // The zero-record notice is untouched; only the ambiguity one is gone.
      expect(lookupNoticeVia(SPQ, await lookupVia(SPQ, "Bun"))).toBeUndefined();
      expect(
        lookupNoticeVia(SPQ, await lookupVia(SPQ, "Focaccia")),
      ).toBeUndefined();
    });
  });
});

describe("a glob says what it did", () => {
  /** More same-family entities than one lookup's patterns may expand to. */
  const FAMILY = GLOB_EXPANSION_CAP + 12;
  const pad = (index: number): string => String(index).padStart(3, "0");
  const FAMILY_TTL = Array.from(
    { length: FAMILY },
    (_, index) =>
      `ex:roll.${pad(index)} a ex:Bread ; ex:bakeName "roll.${pad(index)}" .`,
  ).join("\n");

  let rt: PragmaRuntime;
  beforeAll(async () => {
    ({ rt } = await buildFixtureRuntime({
      ttl: KITCHEN_TTL + BAKERY_AMBIGUOUS_TTL + FAMILY_TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "detailed",
    }));
  });
  afterAll(async () => {
    (await rt.store.get()).store.dispose();
  });

  const lookup = (...name: string[]): Promise<LookupOutput> => {
    const verb = compilePack(
      SPQ,
      distributionSource("t"),
      RECIPE_PREFIXES,
    ).find((v) => verbKey(v.path) === "sbake lookup");
    if (!verb) throw new Error("no lookup verb");
    return verb.run({ name }, rt) as Promise<LookupOutput>;
  };
  const formatters = lookupFormatters(
    SPQ.lookup as PackLookup,
    RECIPE_PREFIXES,
  );

  it("cuts a wide pattern at the cap and reports the true total", async () => {
    const out = await lookup("roll.*");
    expect(out.results).toHaveLength(GLOB_EXPANSION_CAP);
    expect(out).toMatchObject({ truncated: true, total: FAMILY });
  });

  it("says so in each surface's own spelling, and in the condensed body", async () => {
    const out = await lookup("roll.*");
    const counted = `${GLOB_EXPANSION_CAP} of ${FAMILY} matches shown.`;
    expect(formatters.notice?.(out, "cli")).toContain(counted);
    expect(formatters.notice?.(out, "cli")).toContain("`--detail summary`");
    expect(formatters.notice?.(out, "mcp")).toContain('`detail: "summary"`');
    expect(formatters.llm(out).split("\n").at(-1)).toContain(counted);
    expect(JSON.parse(formatters.json(out)).total).toBe(FAMILY);
  });

  it("does not advise summary to a caller already there", () => {
    const out: LookupOutput = {
      results: [],
      errors: [],
      truncated: true,
      total: FAMILY,
      detail: "summary",
    };
    expect(formatters.notice?.(out, "mcp")).toBe(
      `0 of ${FAMILY} matches shown. Narrow the pattern to reach the rest.`,
    );
  });

  it("counts ENTITIES: a name route and an IRI route to the same ones are one total", async () => {
    const out = await lookup("roll.*", "ex:roll.*");
    expect(out.total).toBe(FAMILY);
    expect(out.results).toHaveLength(GLOB_EXPANSION_CAP);
  });

  it("cuts the same fifty every time, in name order", async () => {
    const names = (await lookup("roll.*")).results.map((e) => e.name);
    expect(names).toEqual(
      Array.from({ length: GLOB_EXPANSION_CAP }, (_, i) => `roll.${pad(i)}`),
    );
    expect((await lookup("*.0*", "roll.*")).results.map((e) => e.name)).toEqual(
      names,
    );
  });

  it("says nothing about a pattern answered in full", async () => {
    const out = await lookup("roll.00*");
    expect(out.results).toHaveLength(10);
    expect(out.truncated).toBeUndefined();
    expect(formatters.notice?.(out, "cli")).toBeUndefined();
  });

  it("counts an entry ONCE across overlapping patterns", async () => {
    // Twenty-seven matches over twenty-five entries: `roll.001` and
    // `roll.011` are each matched twice and answered once.
    const out = await lookup("roll.00*", "roll.0*1", "roll.01*");
    expect(out.truncated).toBeUndefined();
    expect(out.results.map((entity) => entity.name)).toHaveLength(25);
    expect(new Set(out.results.map((entity) => entity.uri)).size).toBe(25);
  });

  it("answers once for an entity a name pattern and an IRI pattern both reach", async () => {
    const out = await lookup("roll.001", "ex:roll.001", "ex:roll.00*");
    expect(out.results).toHaveLength(10);
  });

  it("never cuts a literal — not even one a cut pattern also matched", async () => {
    const last = `roll.${pad(FAMILY - 1)}`;
    const out = await lookup("roll.*", last);
    expect(out.results.map((entity) => entity.name)).toContain(last);
    expect(out.results).toHaveLength(GLOB_EXPANSION_CAP + 1);
  });
});
