/**
 * The entity read writes each predicate key and literal datatype as a name
 * that turns back into exactly one IRI: the plain compacted name, unless that
 * name would read back as another IRI. Over the shipped graph that exception
 * must never fire, so `graph inspect --format json` (what the MCP tool answers
 * with) spends no byte on it: every predicate and datatype the graph uses
 * compacts exactly as a plain prefix compaction does.
 *
 * Checked over the IRIs themselves rather than entity by entity: a read's keys
 * and datatypes are drawn from these sets, so this covers every entity at once.
 */

import type { PragmaRuntime } from "@canonical/prism-cli/testing";
import {
  bootRuntime,
  compactName,
  compactUri,
  TEST_FLAGS,
} from "@canonical/prism-cli/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let rt: PragmaRuntime;
beforeAll(() => {
  rt = bootRuntime(TEST_FLAGS);
});
afterAll(async () => {
  (await rt.store.get()).store.dispose();
});

/** The distinct IRIs one SELECT binds to `?iri`. */
async function selectIris(sparql: string): Promise<string[]> {
  const result = await rt.query.sparql(sparql);
  if (result.type !== "select") return [];
  return result.bindings.map((row) => String(row.iri));
}

describe("graph inspect names over the shipped graph (PROTECTED)", () => {
  it("compacts every predicate and datatype as a plain prefix compaction", async () => {
    const { prefixes } = await rt.store.get();
    const iris = [
      ...(await selectIris("SELECT DISTINCT ?iri WHERE { ?s ?iri ?o }")),
      ...(await selectIris(
        "SELECT DISTINCT ?iri WHERE { ?s ?p ?o FILTER(isLiteral(?o)) BIND(DATATYPE(?o) AS ?iri) }",
      )),
    ];
    expect(iris.length).toBeGreaterThan(0);
    expect(
      iris.filter(
        (iri) => compactName(iri, prefixes) !== compactUri(iri, prefixes),
      ),
    ).toEqual([]);
  });
});
