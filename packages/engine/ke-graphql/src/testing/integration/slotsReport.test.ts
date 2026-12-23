// =============================================================================
// Slots beside the store's validation report: the report's triples sit in a
// graph of the union default graph, and no slot, fact or class label may read
// them. The SDL, slots included, is byte-identical across loads and across
// validation modes.
// =============================================================================

import { createStore, type Store, type ValidationMode } from "@canonical/ke";
import { graphql } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import { PREFIXES, SLOTS_TTL } from "../index.js";

const EX = "http://example.org/";

/** A shape every Block breaks, so the report has a result for each. */
const SHAPES = `
@prefix ex: <${EX}> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
ex:BlockShape a sh:NodeShape ;
  sh:targetClass ex:Block ;
  sh:property [ sh:path ex:missing ; sh:minCount 1 ;
    sh:message "A block needs something it never has." ] .
`;

const stores: Store[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) {
    store.dispose();
  }
});

const boot = async (validation: ValidationMode | undefined) => {
  const store = await createStore({
    sources: [{ content: SLOTS_TTL }, { content: SHAPES }],
    prefixes: PREFIXES,
    ...(validation === undefined ? {} : { validation }),
  });
  stores.push(store);
  return { store, result: await compile(store) };
};

const SLOTS = `slots {
  label category description facts { name value }
  location { name value } parent { name value } status { value } version { value }
}`;

const answers = async ({ store, result }: Awaited<ReturnType<typeof boot>>) =>
  Promise.all(
    ["button", "icon", "label", "bare", "first", "second", "third", "loop"].map(
      async (local) =>
        (
          await graphql({
            schema: result.schema,
            contextValue: result.createContext(store),
            source: `{ node(id: "${EX}${local}") { _meta {
              type { label _meta { title label } } ${SLOTS}
            } } }`,
          })
        ).data,
    ),
  );

describe("slots beside a validation report", () => {
  it("emit the same SDL across loads and validation modes", async () => {
    const plain = await boot(undefined);
    const again = await boot(undefined);
    const reported = await boot("report");
    expect(plain.result.sdl).toContain("type EntitySlots");
    expect(again.result.sdl).toBe(plain.result.sdl);
    expect(reported.result.sdl).toBe(plain.result.sdl);
  });

  it("read no report triple: every slot, fact and class label answers as without the report", async () => {
    const reported = await boot("report");
    const report = await graphql({
      schema: reported.result.schema,
      contextValue: reported.result.createContext(reported.store),
      source: "{ validation { total: resultCount } }",
    });
    // The report is there, with a result for each block.
    expect(report.data).toEqual({
      validation: { total: expect.any(Number) },
    });
    expect(
      (report.data as { validation: { total: number } }).validation.total,
    ).toBeGreaterThan(0);
    expect(await answers(reported)).toEqual(
      await answers(await boot(undefined)),
    );
  });
});
