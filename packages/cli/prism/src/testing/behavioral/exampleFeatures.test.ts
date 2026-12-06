/**
 * Kernel features run end to end on the suite's own distribution. The
 * example's `menu` noun (`fixtures/example/menus.ts`): tier scope with a base,
 * scope-weighted lookup, a fixed-count sample, and an expand cell blank on the
 * entity's own row. Its `bake` noun (`fixtures/example/bakery.ts`): a GraphQL
 * lookup over an interface, names derived from the IRI, an expand's declared
 * order, and a cell holding a set of values.
 */

import { describe, expect, it } from "vitest";
import { runCli } from "../helpers/runCli.js";

/** The `data` of a `--format json` envelope. */
const json = (args: readonly string[]): unknown => {
  const result = runCli([...args, "--format", "json"]);
  expect(result.exitCode, result.stderr).toBe(0);
  return (JSON.parse(result.stdout) as { data: unknown }).data;
};

const names = (rows: unknown): string[] =>
  (rows as { name: string; region: string }[]).map(
    (row) => `${row.name}@${row.region}`,
  );

describe("the example distribution's menus (PROTECTED)", () => {
  it("scopes a list to the top-level regions by default", () => {
    const data = json(["menu", "list"]) as { rows?: unknown } | unknown[];
    const rows = Array.isArray(data) ? data : (data as { rows: unknown }).rows;
    expect(names(rows)).toEqual(["Brunch@europe", "Tasting@world"]);
  });

  it("widens a list to a region, its ancestors and the base", () => {
    const data = json(["menu", "list", "--tier", "europe/spain"]) as
      | { rows?: unknown }
      | unknown[];
    const rows = Array.isArray(data) ? data : (data as { rows: unknown }).rows;
    expect(names(rows).sort()).toEqual(
      [
        "Brunch@europe",
        "Tapas@europe/spain",
        "Tasting@europe/spain",
        "Tasting@world",
      ].sort(),
    );
  });

  it("ranks the shallower region first for a shared name", () => {
    const result = runCli(["menu", "lookup", "Tasting", "--tier", "all"]);
    expect(result.exitCode, result.stderr).toBe(0);
    const world = result.stdout.indexOf("world");
    const spain = result.stdout.indexOf("europe/spain");
    expect(world).toBeGreaterThan(-1);
    expect(spain).toBeGreaterThan(world);
  });

  it("blanks the origin of a course first served on the menu itself", () => {
    const result = runCli([
      "menu",
      "lookup",
      "Tapas",
      "--detail",
      "detailed",
      "--format",
      "json",
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    const text = result.stdout;
    // Croquetas were first served on Tapas: blank. The soup came from Tasting.
    expect(text).toContain("Tasting");
    expect(text).not.toMatch(/"from":\s*"Tapas"/);
  });

  it("samples a fixed count with no count argument", () => {
    const result = runCli(["menu", "sample", "--format", "json"]);
    expect(result.exitCode, result.stderr).toBe(0);
    const extra = runCli(["menu", "sample", "3"]);
    expect(extra.exitCode).toBe(2);
  });
});

/** One bake, looked up at a level, as its JSON entity. */
const bake = (name: string, detail: string): Record<string, unknown> => {
  const data = json(["bake", "lookup", name, "--detail", detail]) as {
    results: Record<string, unknown>[];
  };
  expect(data.results).toHaveLength(1);
  return data.results[0] as Record<string, unknown>;
};

/** The pairings rows of sourdough's detailed lookup. */
type Pairing = Record<string, string | undefined>;

describe("the example distribution's bakes (PROTECTED)", () => {
  it("resolves a lookup through the GraphQL interface its graphqlType names", () => {
    // `ex:hasIngredient` is asserted only in reverse (`ex:inGroup`), so the
    // nested items arrive only through the compiled inverse-union resolver,
    // on the `Bake` interface the lookup's three classes share.
    const entity = bake("Sourdough", "standard");
    expect(entity.oven).toBe("https://example.com/recipes#stone");
    expect(entity.ingredients).toEqual([
      { group: "flour", items: ["rye", "wheat"] },
      { group: "seeds", items: ["sesame"] },
    ]);
    // Below its level the SPARQL-lane expand is not fetched at all.
    expect(entity.pairings).toBeUndefined();
  });

  it("lists a bake with no name under its IRI-derived name, and looks it up by it", () => {
    const rows = json(["bake", "list"]) as { uri: string; name: string }[];
    expect(rows).toContainEqual(
      expect.objectContaining({
        uri: "https://example.com/recipes#cake.carrot.spiced",
        name: "cake/carrot/spiced",
      }),
    );
    // The two halves of the grammar answer over ONE population: every name
    // the list publishes resolves.
    for (const row of rows) {
      expect(bake(row.name, "summary").uri).toBe(row.uri);
    }
  });

  it("orders an expand's rows by its declared orderBy, not the store's order", () => {
    // Declared out of reading order in the graph; moment, then serving, then
    // rank is what the story asks for.
    const rows = bake("Sourdough", "detailed").pairings as Pairing[];
    expect(
      rows.map((row) => `${row.moment}/${row.serving}/${row.rank}`),
    ).toEqual([
      "afters/glass/1",
      "dinner/glass/1",
      "dinner/glass/2",
      "dinner/pint/1",
    ]);
  });

  it("folds a property's several values into one cell where the field is many", () => {
    const rows = bake("Sourdough", "detailed").pairings as Pairing[];
    // Red wine is served in two vessels: one row, both names, sorted.
    expect(rows.filter((row) => row.drink === "red wine")).toEqual([
      expect.objectContaining({ glasses: "goblet tumbler" }),
    ]);
    expect(rows).toHaveLength(4);
  });

  it("blanks the via cell on the bake's own pairings and prints it otherwise", () => {
    const rows = bake("Sourdough", "detailed").pairings as Pairing[];
    expect(rows.find((row) => row.drink === "port")?.via).toBe(
      "Walnut Filling",
    );
    expect(
      rows.filter((row) => row.drink !== "port").map((row) => row.via),
    ).toEqual([undefined, undefined, undefined]);
  });
});
