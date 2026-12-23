/**
 * `graph inspect` over the example graph, with the probe overlay the entity
 * read needs (`fixtures/example/bakery.ts`).
 *
 * Resolves a prefixed name / absolute IRI and returns every predicate/object on
 * the subject, ordered by predicate. (The identical-content mirror with the MCP
 * resource read is asserted in the resources suite.)
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verbKey } from "../../kernel/packs/uniqueness.js";
import type { InspectResult } from "../../kernel/runtime/readEntity.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { BAKERY_PROBES_TTL } from "../../testing/fixtures/example/bakery.js";
import { KITCHEN_TTL } from "../../testing/fixtures/packs/kitchen.js";
import { RECIPE_PREFIXES } from "../../testing/fixtures/packs/recipe.js";
import { buildFixtureRuntime } from "../../testing/helpers/packRuntime.js";
import readTriples from "../../testing/helpers/readTriples.js";
import { graphModule } from "./index.js";

const EX = "https://example.com/recipes#";
const TTL = KITCHEN_TTL + BAKERY_PROBES_TTL;
const inspectVerb = graphModule.verbs.find(
  (v) => verbKey(v.path) === "graph inspect",
) as VerbSpec;

let rt: PragmaRuntime;
beforeAll(async () => {
  ({ rt } = await buildFixtureRuntime({
    ttl: TTL,
    prefixes: RECIPE_PREFIXES,
  }));
});
afterAll(async () => {
  (await rt.store.get()).store.dispose();
});

describe("graph inspect", () => {
  it("resolves a prefixed name and groups triples by predicate", async () => {
    const result = (await inspectVerb.run(
      { uri: "ex:sourdough" },
      rt,
    )) as InspectResult;
    expect(result.uri).toBe(`${EX}sourdough`);
    expect(result.prefixed).toBe("ex:sourdough");
    const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
    const typeGroup = result.groups.find((g) => g.predicate.value === rdfType);
    // The object is a NamedNode, so it compacts and stays addressable.
    expect(typeGroup?.objects[0]).toMatchObject({
      termType: "NamedNode",
      value: `${EX}Bread`,
      prefixed: "ex:Bread",
    });
    const summary = result.groups.find(
      (g) => g.predicate.value === `${EX}blurb`,
    );
    expect(summary?.objects[0]).toMatchObject({
      termType: "Literal",
      value: "A slow loaf with an open crumb and a dark crust.",
    });
  });

  it("never compacts a literal, only a named node", async () => {
    // The lossy string view could not tell these apart, so a literal whose text
    // began with a namespace IRI was rewritten into something that read back as
    // an IRI. Reading ke's term view is what closes that: `ex:photo` here
    // holds a STRING that starts with the `ex:` namespace.
    const result = (await inspectVerb.run(
      { uri: "ex:literalTrap" },
      rt,
    )) as InspectResult;
    const trap = result.groups.find((g) => g.predicate.value === `${EX}photo`);
    expect(trap?.objects[0]?.termType).toBe("Literal");
    expect(trap?.objects[0]?.value).toBe(`${EX}not-an-iri`);
    expect(trap?.objects[0]?.prefixed).toBeUndefined();
  });

  it("carries inbound relations with a true count, capped by detail", async () => {
    // `ex:sourdough.walnut` is the OBJECT of `ex:hasFilling` — the relation
    // lives on the other side of the arrow, so a subject-only read could never
    // surface which bread holds this filling.
    const result = (await inspectVerb.run(
      { uri: "ex:sourdough.walnut" },
      rt,
    )) as InspectResult;
    const held = result.inbound.find(
      (g) => g.predicate.value === `${EX}hasFilling`,
    );
    expect(held?.count).toBeGreaterThan(0);
    expect(held?.subjects[0]?.prefixed).toBe("ex:sourdough");
  });

  it("inlines blank nodes as records rather than dead handles", async () => {
    const result = (await inspectVerb.run(
      { uri: "ex:blankHolder" },
      rt,
    )) as InspectResult;
    // The blank object itself is marked unreachable...
    const via = result.groups.find((g) => g.predicate.value === `${EX}note`);
    expect(via?.objects[0]).toMatchObject({
      termType: "BlankNode",
      addressable: false,
    });
    // ...and its content is served as records instead. Asserted as a SET: the
    // order is content-derived (see the next case), never the input order.
    // Record VALUES are terms, not strings: a record's members are as much part
    // of the graph as the subject's own, and flattening them would reintroduce
    // the IRI-versus-literal ambiguity the term projection exists to close.
    const changes = result.nested["ex:note"] ?? [];
    expect(changes).toHaveLength(2);
    expect(changes.map((row) => row["ex:noteType"]?.value).sort()).toEqual([
      "decision",
      "revision",
    ]);
    expect(changes[0]?.["ex:noteType"]?.termType).toBe("Literal");
    // `rdf:type` is hoisted to `type` rather than repeated as a field, and stays
    // a NamedNode — so the Turtle serializer can write it back as `a ex:X`.
    expect(changes[0]?.type).toMatchObject({
      termType: "NamedNode",
      prefixed: "ex:Note",
    });
  });

  it("counts every inbound edge at summary while listing none", async () => {
    // The cap is what keeps a hub read bounded — this graph's worst is 335
    // inbound edges. `count` must stay the TRUE total at every level: a sample
    // silently passing for the whole set is how "1 implementation" becomes a
    // wrong answer. `ex:stone` is the oven both breads point at.
    const summary = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "summary",
    });
    const result = (await inspectVerb.run(
      { uri: "ex:stone" },
      summary.rt,
    )) as InspectResult;
    (await summary.rt.store.get()).store.dispose();

    const oven = result.inbound.find((g) => g.predicate.value === `${EX}oven`);
    expect(result.detail).toBe("summary");
    expect(oven?.count).toBe(2);
    expect(oven?.subjects).toEqual([]);
    expect(oven?.truncated).toBe(true);
    // Blank-node inlining is skipped at summary — it is the expensive half.
    expect(result.nested).toEqual({});
  });

  it("samples a roster instead of listing it, keeping the count exact", async () => {
    // A relation and a roster are not the same kind of edge. `ex:oven` here
    // fans in 22 deep — past the threshold — so the read shows exemplars and
    // says so, rather than paging a list verb's job through a resource read.
    // Listing rosters cost a `detailed` read 19.5 KB on one class of the real
    // graph and 20.9 KB on one tier.
    const detailed = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "detailed",
    });
    const result = (await inspectVerb.run(
      { uri: "ex:rosterHub" },
      detailed.rt,
    )) as InspectResult;
    (await detailed.rt.store.get()).store.dispose();

    const roster = result.inbound.find(
      (g) => g.predicate.value === `${EX}oven`,
    );
    expect(roster?.count).toBe(22);
    expect(roster?.sampled).toBe(true);
    expect(roster?.truncated).toBe(true);
    // Exemplars, not a page — far fewer than the 22 a listed relation would show.
    expect(roster?.subjects.length).toBeLessThan(10);
    expect(roster?.subjects.length).toBeGreaterThan(0);
  });

  it("lists a narrow relation in full, unsampled", async () => {
    // The counterpart: `ex:hasFilling` fans in once, so every subject is
    // part of the answer and none of this bounding applies.
    const result = (await inspectVerb.run(
      { uri: "ex:sourdough.walnut" },
      rt,
    )) as InspectResult;
    const held = result.inbound.find(
      (g) => g.predicate.value === `${EX}hasFilling`,
    );
    expect(held?.sampled).toBeUndefined();
    expect(held?.truncated).toBeUndefined();
    expect(held?.subjects).toHaveLength(held?.count ?? 0);
  });

  it("resolves the level from config when no flag is given", async () => {
    // A resource read carries no params, so config is the level it lands on.
    const configured = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: RECIPE_PREFIXES,
      configDetail: "summary",
      detailOrigin: "project",
    });
    const result = (await inspectVerb.run(
      { uri: "ex:stone" },
      configured.rt,
    )) as InspectResult;
    (await configured.rt.store.get()).store.dispose();
    expect(result.detail).toBe("summary");
  });

  it("orders nested records by content, not by blank-node label", async () => {
    // Oxigraph re-mints blank-node labels on every load, so ordering by them
    // made two reads of the same unchanged entity disagree.
    const first = (await inspectVerb.run(
      { uri: "ex:blankHolder" },
      rt,
    )) as InspectResult;
    const second = (await inspectVerb.run(
      { uri: "ex:blankHolder" },
      rt,
    )) as InspectResult;
    expect(first.nested).toEqual(second.nested);
  });

  it("resolves an absolute IRI to the same result", async () => {
    const byPrefixed = (await inspectVerb.run(
      { uri: "ex:sourdough" },
      rt,
    )) as InspectResult;
    const byIri = (await inspectVerb.run(
      { uri: `${EX}sourdough` },
      rt,
    )) as InspectResult;
    expect(byIri).toEqual(byPrefixed);
  });

  it("rejects an unknown subject with a not-found error", async () => {
    await expect(inspectVerb.run({ uri: "ex:nonesuch" }, rt)).rejects.toThrow(
      /not found/i,
    );
  });

  it("rejects an injection payload in the URI instead of embedding it", async () => {
    // A prefixed name whose local part tries to break out of the `<iri>` token:
    // resolveUri → assertSafeIri rejects the IRI-breaking characters (`>`, `}`,
    // whitespace) BEFORE any SPARQL is built, so the payload never reaches the
    // query text. It must surface as INVALID_INPUT, not a benign not-found.
    await expect(
      inspectVerb.run({ uri: 'ex:sourdough> } INSERT { ?s ?p "x" } #' }, rt),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
});

describe("bounds and losslessness the review surfaced", () => {
  it("counts EVERY inbound predicate exactly, whatever the exemplar bound", async () => {
    // One capped query answered counting and exhibiting at once, and answered
    // neither: a single LIMIT applies to the whole ordered result, so the first
    // predicate to fill it under-reported its own count AND every predicate
    // after it vanished — while `count` promised the true total. The roster hub
    // here fans in 22 deep, well past what any level exhibits.
    const result = (await inspectVerb.run(
      { uri: "ex:rosterHub" },
      rt,
    )) as InspectResult;
    const roster = result.inbound.find(
      (g) => g.predicate.value === `${EX}oven`,
    );
    expect(roster?.count).toBe(22);
    // Counted in full, exhibited in part — the two are now separate questions.
    expect(roster?.subjects.length).toBeLessThan(22);
    // And the quiet neighbour survives the noisy one. Under the single capped
    // query, a predicate ordered after one that filled the limit was dropped
    // from the answer entirely.
    const quiet = result.inbound.find(
      (g) => g.predicate.value === `${EX}hasFilling`,
    );
    expect(quiet?.count).toBe(1);
    expect(quiet?.subjects[0]?.prefixed).toBe("ex:probe.quiet");
  });

  it("keeps a blank node reachable from two predicates under both", async () => {
    // Keyed by node alone, whichever `via` arrived first won and the second
    // edge disappeared — and Turtle filters the ordinary blank object out too,
    // so nothing was left to notice the loss by.
    const result = (await inspectVerb.run(
      { uri: "ex:doubleLinked" },
      rt,
    )) as InspectResult;
    expect(result.nested["ex:note"]).toHaveLength(1);
    expect(result.nested["ex:tastingNote"]).toHaveLength(1);
  });

  it("says nothing about addressability at a level that exhibits none", async () => {
    // At `summary` EVERY group is empty because the level shows no exemplars.
    // Concluding "none individually addressable" there libels subjects that are
    // perfectly nameable, so the group records what it WOULD have shown.
    const summary = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: RECIPE_PREFIXES,
      detail: "summary",
    });
    const result = (await inspectVerb.run(
      { uri: "ex:stone" },
      summary.rt,
    )) as InspectResult;
    (await summary.rt.store.get()).store.dispose();
    const oven = result.inbound.find((g) => g.predicate.value === `${EX}oven`);
    expect(oven?.exhibits).toBe(0);
    expect(oven?.count).toBeGreaterThan(0);
  });

  it("carries the prefix map the payload was compacted against", async () => {
    // A renderer that re-derives it from named nodes misses any prefix used
    // only by the subject, a nested record key, or a literal datatype — and
    // then emits compact names with no matching `@prefix`, i.e. invalid Turtle.
    const result = (await inspectVerb.run(
      { uri: "ex:sourdough" },
      rt,
    )) as InspectResult;
    expect(result.prefixes.ex).toBe(EX);
  });

  it("keeps an RDF 1.2 literal direction rather than flattening it", async () => {
    const result = (await inspectVerb.run(
      { uri: "ex:directional" },
      rt,
    )) as InspectResult;
    const label = result.groups.find(
      (g) => g.predicate.value === `${EX}bakeName`,
    );
    expect(label?.objects[0]).toMatchObject({
      termType: "Literal",
      language: "ar",
      direction: "rtl",
    });
  });
});

describe("an outbound predicate is cut below `detailed`, and says so", () => {
  // One subject asserting a wide predicate both ways: 14 named objects, and 12
  // blank ones that inline as records.
  const indexes = Array.from({ length: 14 }, (_, index) => index);
  const WIDE_TTL = [
    "@prefix ex: <https://example.com/recipes#> .",
    `ex:wide ex:bakeName "Wide" ;`,
    `  ex:uses ${indexes.map((index) => `ex:part.${index}`).join(", ")} ;`,
    `  ex:binds ${indexes
      .slice(0, 12)
      .map((index) => `[ ex:rank ${index} ]`)
      .join(", ")} .`,
  ].join("\n");

  const readAt = async (
    detail: "summary" | "standard" | "detailed",
  ): Promise<InspectResult> => {
    const fixture = await buildFixtureRuntime({
      ttl: WIDE_TTL,
      prefixes: RECIPE_PREFIXES,
      detail,
    });
    try {
      return (await inspectVerb.run(
        { uri: "ex:wide" },
        fixture.rt,
      )) as InspectResult;
    } finally {
      (await fixture.rt.store.get()).store.dispose();
    }
  };
  const group = (result: InspectResult, local: string) =>
    result.groups.find((g) => g.predicate.value === `${EX}${local}`);

  it("lists the head and states the true count at standard", async () => {
    const result = await readAt("standard");
    expect(group(result, "uses")).toMatchObject({ truncated: true, count: 14 });
    expect(group(result, "uses")?.objects).toHaveLength(10);
    // The inlined records follow the objects that survived the cut.
    expect(group(result, "binds")?.count).toBe(12);
    expect(result.nested["ex:binds"]).toHaveLength(10);
    // A predicate under the cap carries neither marker.
    expect(group(result, "bakeName")).not.toHaveProperty("truncated");
    expect(group(result, "bakeName")).not.toHaveProperty("count");
  });

  it("keeps a few at summary rather than none", async () => {
    expect(group(await readAt("summary"), "uses")?.objects).toHaveLength(3);
  });

  it("cuts nothing at detailed", async () => {
    const result = await readAt("detailed");
    expect(group(result, "uses")?.objects).toHaveLength(14);
    expect(group(result, "uses")).not.toHaveProperty("truncated");
    expect(result.nested["ex:binds"]).toHaveLength(12);
  });

  it("prints the count in the plain and the Turtle forms", async () => {
    const result = await readAt("standard");
    const formatters = inspectVerb.output.formatters;
    expect(formatters.plain(result)).toContain(
      "ex:uses (14 objects, showing 10):",
    );
    const turtle = formatters.llm(result);
    expect(turtle).toContain(
      "  # ex:uses — 14 objects, showing 10\n  ex:uses ",
    );
    expect(turtle).toContain(
      "  # ex:binds — 12 objects, showing 10\n  ex:binds\n",
    );
  });
});

describe("graph inspect keeps IRIs that compact to one name apart", () => {
  // Under a prefix `urn` bound to `https://example.com/urn/`, the absolute IRI
  // `urn:isbn:1` reads as the prefixed name of `https://example.com/urn/isbn:1`.
  // The read writes the second as `urn:isbn:1` and the first as `<urn:isbn:1>`,
  // so the Turtle it prints asserts exactly the triples the graph holds.
  const URN = "https://example.com/urn/";
  const TTL = `
@prefix ex: <https://example.com/recipes#> .
ex:clash ex:edition "5"^^<urn:isbn:1>, "6"^^<${URN}isbn:1> ;
  ex:note [ <urn:isbn:1> "a" ], [ <${URN}isbn:1> "b" ] .
`;
  let clashRt: PragmaRuntime;
  beforeAll(async () => {
    ({ rt: clashRt } = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: { ...RECIPE_PREFIXES, urn: URN },
    }));
  });
  afterAll(async () => {
    (await clashRt.store.get()).store.dispose();
  });

  it("prints Turtle that reads back to the graph's triples", async () => {
    const result = (await inspectVerb.run(
      { uri: "ex:clash" },
      clashRt,
    )) as InspectResult;
    const turtle = inspectVerb.output.formatters.llm(result);
    expect(await readTriples(turtle)).toEqual(await readTriples(TTL));
  });

  it("writes the IRI that reads as a prefixed name in angle brackets", async () => {
    const result = (await inspectVerb.run(
      { uri: "ex:clash" },
      clashRt,
    )) as InspectResult;
    const rows = result.nested["ex:note"] ?? [];
    expect(rows.map((row) => Object.keys(row)).sort()).toEqual([
      ["<urn:isbn:1>"],
      ["urn:isbn:1"],
    ]);
    const edition = result.groups.find(
      (g) => g.predicate.value === `${EX}edition`,
    );
    expect(edition?.objects.map((o) => o.datatype).sort()).toEqual([
      "<urn:isbn:1>",
      "urn:isbn:1",
    ]);
  });
});
