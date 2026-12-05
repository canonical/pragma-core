/**
 * The MCP resource surface over pragma's SHIPPED graph: the listing's size on
 * the real snapshot, the collections pragma's stories declare, and the weight
 * its block story puts on subcomponents. The machinery itself is tested in
 * prism over an example graph; these cases pin what pragma ships.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capabilities } from "../../../../prism/src/capabilities/index.js";
import {
  buildResourceList,
  collectListable,
  completionWeights,
  rankUriCompletions,
} from "../../../../prism/src/capabilities/resources/provider.js";
import { readPackIndex } from "../../../../prism/src/kernel/completion/entitySource.js";
import type { McpListable } from "../../../../prism/src/kernel/spec/types.js";
import { projectMcp } from "../../../../prism/src/testing/helpers/projectMcp.js";

/**
 * An abox individual of the shipped graph and the tbox class it instantiates,
 * so the collection-vs-individual split has both sides. Named, not counted —
 * the roster moves whenever the design system does.
 */
const BUTTON_NAME = "ds:global.component.button";
const BUTTON_URI = `pragma:${BUTTON_NAME}`;
const COMPONENT_URI = "pragma:ds:Component";

/** The distribution's own declared listing — the union every module contributes. */
const declaredListing = (): McpListable => collectListable(capabilities);

/**
 * The listing budget, in bytes of the `resources/list` payload.
 *
 * Payload SIZE is the property that once regressed (712 entries / ~155 KB on
 * every connect), and an agent pays for it twice: in transfer, and in the
 * context window it can no longer spend on the task. Raised from 60,000 to
 * 100,000 on 2026-09-01, when the `@canonical/token-ontology` pack took the
 * payload to 65,119 bytes: the per-class counts are how an agent gets the
 * shape of the graph before a single lookup. Cost scales with the number of
 * T-Box terms, not packs. When this ceiling is next reached, scope the T-Box
 * slice or paginate it — do not raise the number again.
 */
const LISTING_BUDGET_BYTES = 100_000;

describe("resource listing over the shipped snapshot (PROTECTED)", () => {
  it("lists the declared COLLECTIONS with their counts, not the individuals", async () => {
    const index = await readPackIndex({ kind: "embedded" });
    const resources = buildResourceList(index, declaredListing());
    const component = resources.find((r) => r.uri === COMPONENT_URI);
    expect(component?._meta?.["pragma/instanceCount"]).toBe(
      index?.instanceCountByType["https://ds.canonical.com/Component"],
    );
    expect(resources.some((r) => r.uri === BUTTON_URI)).toBe(false);
    expect(resources.length).toBeLessThan((index?.entities.length ?? 0) / 4);
  });

  it("keeps the whole listing inside the payload budget", async () => {
    const resources = buildResourceList(
      await readPackIndex({ kind: "embedded" }),
      declaredListing(),
    );
    // UTF-8 BYTES: the budget is about what crosses the wire.
    const bytes = Buffer.byteLength(JSON.stringify({ resources }), "utf8");
    expect(
      bytes,
      `resources/list payload is ${bytes} bytes — every connect spends it`,
    ).toBeLessThan(LISTING_BUDGET_BYTES);
  });

  it("sinks subcomponents below components at equal match, by the block story's weight", async () => {
    // The declared `weights: { "ds:Subcomponent": 0.6 }` on the block story:
    // with ties broken alphabetically alone, `…modal-content-header-close_button`
    // and its kin outranked `ds:global.component.button` for "button".
    const index = await readPackIndex({ kind: "embedded" });
    const entities = index?.entities ?? [];
    const weights = completionWeights(declaredListing());
    expect(weights["ds:Subcomponent"]).toBe(0.6);
    expect(weights["ds:Component"]).toBe(1);
    const typeOf = (prefixed: string) =>
      entities.find((e) => (e.prefixed ?? e.name) === prefixed)?.type;
    const weighted = rankUriCompletions(entities, "button", weights);
    expect(
      weighted.findIndex((uri) => typeOf(uri) === "ds:Subcomponent"),
    ).toBeGreaterThan(
      weighted.findLastIndex((uri) => typeOf(uri) === "ds:Component"),
    );
    const unweighted = rankUriCompletions(entities, "button");
    expect(weighted.indexOf(BUTTON_NAME)).toBeLessThan(
      unweighted.indexOf(BUTTON_NAME),
    );
  });
});

describe("resource surface over the server, on the shipped snapshot (PROTECTED)", () => {
  let harness: Awaited<ReturnType<typeof projectMcp>>;
  beforeAll(async () => {
    harness = await projectMcp(capabilities);
    // Boot the store in the hook, so a cold boot is charged here.
    await harness.readResource(BUTTON_URI);
  }, 60_000);
  afterAll(async () => {
    await harness.cleanup();
  });

  it("keeps what crosses the wire inside the payload budget", async () => {
    const resources = await harness.listResources();
    const bytes = Buffer.byteLength(JSON.stringify({ resources }), "utf8");
    expect(bytes).toBeLessThan(LISTING_BUDGET_BYTES);
  });

  it("autocompletes a design-system entity through the template", async () => {
    const { values } = await harness.completeResource("global.component.butt");
    expect(values).toContain(BUTTON_NAME);
  });
});
