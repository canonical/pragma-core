/**
 * The kernel's scoping and ranking features, run end to end on the suite's
 * own distribution (the example's `menu` noun, `fixtures/example/menus.ts`):
 * tier scope with a base, scope-weighted lookup, a fixed-count sample, and an
 * expand cell blank on the entity's own row.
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
