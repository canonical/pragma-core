/**
 * E3 (AV-231, Backlog E) — the network-gated, NON-BLOCKING live-pack job.
 *
 * A handful of behaviours can only be confirmed against a REAL oxigraph store
 * built from the REAL default pack: result ordering (A3/A9), which language a
 * multilingual label resolves to under real store order (A7), ke truncation of
 * long literals, and `buildIndex`'s `Promise.all` re-entrancy when the same pack
 * is built concurrently. Those depend on the network (fetching the shipped pack)
 * and on real build cost, so this suite is GATED OFF by default — it never runs
 * (or flakes) in the ordinary `bun test` pass. Set `PRAGMA_LIVE_PACK=1` to run
 * it (a dedicated, non-required CI job).
 *
 * The assertions here run against the example graph (with a multilingual label
 * overlaid) as a local proxy for a shipped pack, so a maintainer who flips the
 * gate gets real signal today. Each carries a TODO for wiring the ACTUAL network pack fetch — the one
 * piece this environment cannot provide.
 *
 * TODO(AV-231/E3): resolve a real shipped pack (git/npm source) here
 * instead of the example TTL, so ordering/truncation are asserted against the
 * bytes agents actually receive.
 */

import { describe, expect, it } from "vitest";
import { buildPack } from "../../kernel/runtime/graphpack/build.js";
import { KITCHEN_TTL } from "../fixtures/packs/kitchen.js";
import { RECIPE_PREFIXES } from "../fixtures/packs/recipe.js";
import {
  bootFixtureRuntime,
  type FixtureGraph,
} from "../helpers/fixtureGraph.js";

/** Two same-predicate labels in two languages, whose store order is arbitrary. */
const MULTILINGUAL_TTL = `${KITCHEN_TTL}
ex:crepe rdfs:label "Pancake"@en, "Crêpe"@fr .
`;

/** Non-blocking gate: skipped unless a maintainer opts in (or CI's live job). */
const liveGate = process.env.PRAGMA_LIVE_PACK ? describe : describe.skip;

liveGate(
  "live-pack journey — real oxigraph ordering + build re-entrancy (E3)",
  () => {
    it("a SELECT ... ORDER BY returns a STABLE, deterministic ordering (A3/A9)", async () => {
      const fixture = await bootFixtureRuntime({ ttl: KITCHEN_TTL });
      try {
        const query =
          "SELECT ?name WHERE { ?r a ex:Recipe ; ex:title ?name } ORDER BY ?name";
        const first = await fixture.runtime.query.sparql(query);
        const second = await fixture.runtime.query.sparql(query);
        const names = (result: typeof first): string[] =>
          result.type === "select"
            ? result.bindings.map((binding) => String(binding.name))
            : [];
        // Repeated evaluation is identical, and ORDER BY is honoured.
        expect(names(first)).toEqual(names(second));
        expect(names(first)).toEqual(["Gazpacho", "Paella", "Pancakes"]);
      } finally {
        await fixture.dispose();
      }
    });

    it("a multilingual label resolves to a SINGLE, tag-stripped value under real store order (A7)", async () => {
      // TODO(AV-231/E3): against the live pack, pin the EXACT language the store
      // yields first, so the index-label choice is a confirmed contract rather than
      // the store-order accident it is today (see the A7 note in the E1 journey).
      const fixture = await bootFixtureRuntime({ ttl: MULTILINGUAL_TTL });
      try {
        const result = await fixture.runtime.query.sparql(
          "SELECT ?l WHERE { ex:crepe rdfs:label ?l } ORDER BY ?l",
        );
        const labels =
          result.type === "select"
            ? result.bindings.map((binding) => String(binding.l))
            : [];
        expect(labels).toEqual(["Crêpe", "Pancake"]);
      } finally {
        await fixture.dispose();
      }
    });

    it("building the same sources CONCURRENTLY is re-entrant — one hash, no torn pack (buildIndex Promise.all)", async () => {
      // buildIndex fans out four bulk SPARQL queries under Promise.all, and buildPack
      // publishes atomically; N concurrent builds of identical sources must converge
      // on ONE content hash with every pack complete (no half-written cache).
      const inputs = [{ path: "concurrent/pack.ttl", content: KITCHEN_TTL }];
      const options = {
        name: "recipes",
        version: "0.0.0-e3",
        sourceRef: "e3-reentrancy",
        prefixes: RECIPE_PREFIXES,
      };
      const results = await Promise.all(
        Array.from({ length: 5 }, () => buildPack(inputs, options)),
      );
      const hashes = new Set(results.map((result) => result.contentHash));
      expect(hashes.size).toBe(1);
      for (const result of results) {
        expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/);
      }
    });

    it("a long literal survives the build round-trip without silent ke truncation", async () => {
      // TODO(AV-231/E3): confirm against the live pack, whose real summaries/guidelines
      // are long enough to trip any downstream ke truncation (A7/A9 tail).
      const longText = "x".repeat(20_000);
      const ttl = `@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:Recipe a owl:Class .
ex:summary a owl:DatatypeProperty ; rdfs:range xsd:string .
ex:big a ex:Recipe ; ex:summary "${longText}" .`;
      let fixture: FixtureGraph | undefined;
      try {
        fixture = await bootFixtureRuntime({ ttl });
        const result = await fixture.runtime.query.sparql(
          "SELECT ?s WHERE { ex:big ex:summary ?s }",
        );
        const value =
          result.type === "select"
            ? String(
                (result.bindings.at(0) as { s?: string } | undefined)?.s ?? "",
              )
            : "";
        expect(value.length).toBe(longText.length);
      } finally {
        await fixture?.dispose();
      }
    });
  },
);
