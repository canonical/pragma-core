/**
 * A fixture graph authored to exercise `graph connect`'s traversal POLICY and
 * every one of its five negative answers.
 *
 * This is where exact numbers belong. The shipped pack is about to change —
 * new channel symbols and hundreds of binding records will move every hop count
 * and path set in it — so a test that pinned "these two are exactly 2 hops
 * apart" against real data would fail on a correct change and teach a
 * maintainer to update the fixture rather than to think. Here the data is
 * authored, so the numbers ARE the specification: this graph exists to make one
 * statement per shape, and if a count moves, the behaviour moved.
 *
 * The roster sizes are GENERATED from the kernel's own threshold rather than
 * written out (as the entity read's roster probe in `example/bakery.ts` is): the
 * count is the whole point of the case, and a hand-copied number invites someone to
 * tidy one line away and quietly turn a roster back into a relation. They are
 * also derived from the constant rather than a copy of it, so a change to the
 * threshold moves this fixture with it.
 *
 * What each region is for:
 *
 * - **the chain** `ex:a1 … ex:a8`, one predicate, one edge per node: hop
 *   counting, the default limit, the `--hops` ceiling, and the "no path within
 *   the limit" answer. Deliberately UNTYPED — a class with eight members is a
 *   relation under the fan-in rule, so typing them would connect every pair of
 *   them through their class in two hops and there would be no unconnected pair
 *   left to test.
 * - **the reversed pair** `ex:r1 … ex:r3`: a path that has to be walked against
 *   the direction of one of its edges.
 * - **the fan of three routes** `ex:m1 … ex:m2`: several shortest paths, both
 *   ranking tiebreaks, and the path cap.
 * - **`ex:shares` twice over**: ONE predicate carrying a roster group and a
 *   relation group, which is what a rule keyed on a predicate NAME could never
 *   get right.
 * - **`ex:fansTo`**: the other direction of the same rule — one subject fanning
 *   out past the threshold.
 * - **`ex:isolated`**: in the graph, but with nothing walkable on it at all.
 * - **the blank-node bridge**: a path THROUGH a record, which is the traversal
 *   a per-layer SPARQL query cannot do because a blank node cannot be re-bound
 *   by name.
 */

import { ROSTER_THRESHOLD } from "../../kernel/runtime/readEntity.js";

/** The prefixes the fixture store is built and queried with. */
export const CONNECT_PREFIXES: Readonly<Record<string, string>> = {
  ex: "https://example.invalid/connect/",
  owl: "http://www.w3.org/2002/07/owl#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};

/** How long the hop-counting chain is — long enough to outrun the ceiling. */
export const CHAIN_LENGTH = 8;

/**
 * How many members a group needs to be a roster: one clear of the threshold,
 * plus one so that removing a line does not silently reclassify the group.
 */
export const ROSTER_SIZE = ROSTER_THRESHOLD + 2;

/**
 * The true size of the `(ex:shares, ex:hub)` group: the generated members plus
 * `ex:isolated`, which shares the hub precisely so that it has nothing walkable
 * of its own. Stated rather than left to be recounted, because it is the number
 * the answer reports.
 */
export const HUB_ROSTER_SIZE = ROSTER_SIZE + 1;

/** `ex:a1 -> ex:a2 -> … -> ex:a8`, one admitted edge per link. */
const CHAIN = Array.from(
  { length: CHAIN_LENGTH - 1 },
  (_, index) => `ex:a${index + 1} ex:linksTo ex:a${index + 2} .`,
).join("\n");

/**
 * `ROSTER_SIZE` subjects all asserting `ex:shares ex:hub` — so the group
 * `(ex:shares, ex:hub)` fans in past the threshold and every one of those edges
 * is refused. Each member also holds ONE private relation, so it is still a
 * node the walk can start from: an endpoint with no relation at all is a
 * different answer, and `ex:isolated` is where that one is tested.
 */
const ROSTER = Array.from(
  { length: ROSTER_SIZE },
  (_, index) =>
    `ex:member${index} a ex:Probe ; ex:shares ex:hub ; ex:owns ex:private${index} .`,
).join("\n");

/**
 * One subject asserting `ex:fansTo` at `ROSTER_SIZE` objects — the OTHER
 * direction of the same rule. Its objects share a roster; none of the edges is
 * walkable. Each object holds one private relation, for the same reason the
 * roster members do.
 */
const FAN = `ex:fanHub ${Array.from(
  { length: ROSTER_SIZE },
  (_, index) => `ex:fansTo ex:leaf${index}`,
).join(" ; ")} .
${Array.from(
  { length: ROSTER_SIZE },
  (_, index) => `ex:leaf${index} ex:owns ex:leafPrivate${index} .`,
).join("\n")}`;

/** The fixture ontology + individuals as Turtle. */
export const CONNECT_TTL = `
@prefix ex: <https://example.invalid/connect/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

# ---- Ontology (TBox) ----
ex:Probe a owl:Class ; rdfs:label "Probe" .
ex:Record a owl:Class ; rdfs:label "Record" .

ex:linksTo a owl:ObjectProperty ; rdfs:label "linksTo" .
ex:pointsAt a owl:ObjectProperty ; rdfs:label "pointsAt" .
ex:alpha a owl:ObjectProperty ; rdfs:label "alpha" .
ex:beta a owl:ObjectProperty ; rdfs:label "beta" .
ex:gamma a owl:ObjectProperty ; rdfs:label "gamma" .
ex:shares a owl:ObjectProperty ; rdfs:label "shares" .
ex:fansTo a owl:ObjectProperty ; rdfs:label "fansTo" .
ex:owns a owl:ObjectProperty ; rdfs:label "owns" .
ex:holds a owl:ObjectProperty ; rdfs:label "holds" .
ex:refers a owl:ObjectProperty ; rdfs:label "refers" .

# ---- The chain: hop counting, the limit, and the ceiling ----
${CHAIN}

# ---- The reversed pair: r1 <-pointsAt- r2 -pointsAt-> r3 ----
ex:r2 ex:pointsAt ex:r1 , ex:r3 .

# ---- Three shortest routes from m1 to m2, for ranking and the path cap ----
# via1 stays inside ex:alpha; via3 stays inside ex:gamma; via2 mixes the two.
# So the ranking's second key (fewest distinct predicates) puts via1 and via3
# ahead of via2, and its third key (lexicographic) settles alpha before gamma.
ex:m1 ex:alpha ex:via1 , ex:via2 .
ex:via1 ex:alpha ex:m2 .
ex:via2 ex:beta ex:m2 .
ex:m1 ex:gamma ex:via3 .
ex:via3 ex:gamma ex:m2 .

# ---- ex:shares, as a ROSTER: ${ROSTER_SIZE} subjects on one object ----
${ROSTER}

# ---- ex:shares, as a RELATION: two subjects on one object ----
# The SAME predicate as the roster above. Nothing about the name distinguishes
# these edges; only the fan-in does.
ex:relA a ex:Probe ; ex:shares ex:small .
ex:relB a ex:Probe ; ex:shares ex:small .

# ---- ex:fansTo: one subject past the threshold, the other direction ----
${FAN}

# ---- In the graph, but nothing walkable on it ----
ex:isolated a ex:Probe ; ex:shares ex:hub .

# ---- A path THROUGH a blank-node record ----
ex:bridgeStart ex:holds [ a ex:Record ; ex:refers ex:bridgeEnd ] .
`;
