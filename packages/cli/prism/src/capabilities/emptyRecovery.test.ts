/**
 * Empty-state for pack list verbs (U5, PROTECTED).
 *
 * Listing zero rows is a calm SUCCESS, not an error. The run body returns `[]`
 * (no throw), dispatch renders a non-blank message and exits 0, and JSON stays
 * `[]`. A story's declared `emptyRecovery` becomes that message's HINT — but as
 * guidance on the success path, never a thrown EMPTY_RESULTS (which maps to
 * exit 1 and would break the uniform `ok:true` list contract).
 *
 * The story declares the command WITHOUT a binary name (`sources update`); the
 * renderer prepends the CONSUMING distribution's. The hints asserted below are
 * therefore the JOINED string, which is what a user reads — a story that named
 * a binary itself would render it twice, and the grammar now refuses one.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compilePack } from "../kernel/packs/compile.js";
import { DEFAULT_LIST_LIMIT } from "../kernel/packs/paging.js";
import type { PackDefinition } from "../kernel/packs/types.js";
import { distributionSource } from "../kernel/packs/types.js";
import { verbKey } from "../kernel/packs/uniqueness.js";
import { executeVerb } from "../kernel/project/cli/dispatch.js";
import type { PragmaRuntime } from "../kernel/runtime/types.js";
import { declareVerbs } from "../kernel/spec/call.js";
import type { VerbSpec } from "../kernel/spec/types.js";
import { recipePack } from "../testing/fixtures/packs/recipe.js";
import { dishStory } from "../testing/fixtures/stories/kernelStories.js";
import { buildFixtureRuntime } from "../testing/helpers/packRuntime.js";

/** The example stories, each with a different empty-state recovery. */
const recovering: PackDefinition = {
  ...recipePack,
  noun: "menu",
  list: {
    ...(recipePack.list as NonNullable<PackDefinition["list"]>),
    emptyRecovery: {
      message: "The menu is built from the recipe packs.",
      call: { verb: "sources update" },
    },
  },
};
const pointing: PackDefinition = {
  ...dishStory,
  list: {
    ...(dishStory.list as NonNullable<PackDefinition["list"]>),
    // A noun whose empty answer is never staleness: it points at the verb that
    // reads the vocabulary its filter is drawn from.
    emptyRecovery: {
      message: "Cuisines come from the graph — read them out.",
      call: { verb: "dish cuisines" },
    },
  },
};

const PREFIXES = {
  ex: "https://example.com/recipes#",
  owl: "http://www.w3.org/2002/07/owl#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};

// The recipe ontology (TBox) with NO individuals — a booted-but-empty store.
// It binds every term the reads name, so they answer the empty list this suite
// is about instead of failing as an unbuilt store.
const TTL = `
@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:Recipe a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Recipe ; rdfs:range xsd:string .
ex:cuisine a owl:DatatypeProperty ; rdfs:domain ex:Recipe ; rdfs:range xsd:string .
ex:instructions a owl:DatatypeProperty ; rdfs:domain ex:Recipe ; rdfs:range xsd:string .
`;

let rt: PragmaRuntime;
beforeAll(async () => {
  ({ rt } = await buildFixtureRuntime({ ttl: TTL, prefixes: PREFIXES }));
  // The recoveries name these stories' own verbs; the suite checks every call
  // it renders against the declared verbs.
  for (const pack of [recovering, pointing]) {
    declareVerbs(
      compilePack(pack, distributionSource("recipes.conf.ts"), PREFIXES),
    );
  }
});
afterAll(async () => {
  (await rt.store.get()).store.dispose();
});

const listVerb = (pack: PackDefinition): VerbSpec =>
  compilePack(pack, distributionSource("recipes.conf.ts"), PREFIXES).find(
    (v) => verbKey(v.path) === `${pack.noun} list`,
  ) as VerbSpec;

/**
 * Each example story's list verb, with the hint expected in its empty message:
 * an authored `emptyRecovery` surfaces the call it names (a rebuild, or the
 * verb that reads a filter's vocabulary); a story with none falls back to the
 * generic build/broaden hint.
 */
const PACK_LISTS: readonly { pack: PackDefinition; hint: RegExp }[] = [
  { pack: recovering, hint: /recipes sources update/ },
  { pack: recipePack, hint: /recipes sources update/ },
  { pack: pointing, hint: /recipes dish cuisines/ },
];

const REAL = { dryRun: false, undo: false, yes: false };

describe("pack list empty-state (U5, PROTECTED)", () => {
  it.each(PACK_LISTS)(
    "$pack.noun list on an empty store returns [] — never throws",
    async ({ pack }) => {
      await expect(listVerb(pack).run({}, rt)).resolves.toEqual({
        rows: [],
        limit: DEFAULT_LIST_LIMIT,
      });
    },
  );

  it.each(PACK_LISTS)(
    "$pack.noun list declares a non-blank empty notice (+ hint), JSON stays []",
    ({ pack, hint }) => {
      const { formatters } = listVerb(pack).output;
      // The message + runnable hint live on the empty-state seam — the
      // dispatcher routes them to stderr, keeping plain stdout pure data.
      const empty = { rows: [], limit: DEFAULT_LIST_LIMIT };
      const notice = formatters.notice?.(empty);
      expect(notice).toContain(`No ${pack.noun} entries found.`);
      expect(notice).toMatch(hint);
      // Over MCP the same hint ends in a TOOL CALL: an agent cannot run a
      // command, and `meta.notice` is the only place it reads this.
      const overMcp = formatters.notice?.(empty, "mcp");
      expect(overMcp).toMatch(/Call `[a-z]+_[a-z]+ \{.*\}`\./);
      expect(overMcp).not.toMatch(hint);
      // JSON is the uniform empty array — unchanged by the message.
      expect(formatters.json(empty)).toBe("[]");
      // The llm view stays non-blank too (the `(0)` heading plus the message).
      expect(formatters.llm(empty).trim().length).toBeGreaterThan(0);
    },
  );

  it("dispatch routes the empty message to stderr and exits 0 (end-to-end)", async () => {
    const outcome = await executeVerb(listVerb(recovering), {}, REAL, rt);
    expect(outcome.exitCode).toBe(0);
    // stdout carries no prose a pipe would read as a record; the calm notice
    // and its hint reach the human on stderr.
    expect(outcome.stdout ?? "").not.toContain("No menu entries found.");
    expect(outcome.stderr).toContain("No menu entries found.");
    expect(outcome.stderr).toContain("recipes sources update");
  });
});
