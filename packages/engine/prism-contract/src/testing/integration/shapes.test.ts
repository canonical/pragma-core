// =============================================================================
// The contract's shapes against the knowledge engine and the compiler: they
// read with no unreadable shape, a graph that states its slot rules as the
// contract says validates clean, each way of breaking a rule gives exactly
// its violation, and loading them changes nothing in the compiled schema.
// =============================================================================

import { createStore, DEFINITIONS_GRAPH, type Store } from "@canonical/ke";
import { compile } from "@canonical/ke-graphql";
import { afterEach, describe, expect, it } from "vitest";
import { readContractShapes } from "../../lib/contractShapes.js";

const GRAPHQL = "https://pragma.canonical.com/graphql#";
const SHAPES = "https://pragma.canonical.com/prism-contract/shapes#";
const SH = "http://www.w3.org/ns/shacl#";

/** The slot rules the contract defines, by local name, with their shapes. */
const RULES: [string, string][] = [
  ["titleFrom", "TitleFromRule"],
  ["labelFrom", "LabelFromRule"],
  ["commentFrom", "CommentFromRule"],
  ["definitionFrom", "DefinitionFromRule"],
  ["locationFrom", "LocationFromRule"],
  ["parentFrom", "ParentFromRule"],
  ["statusFrom", "StatusFromRule"],
  ["versionFrom", "VersionFromRule"],
];

const HEAD = `
@prefix ex: <https://shelf.example/onto#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix graphql: <${GRAPHQL}> .
`;

/** A small graph that states every slot rule as the contract says. */
const GRAPH = `${HEAD}
ex:Room a owl:Class ; rdfs:label "Room" .
ex:Book a owl:Class ; rdfs:label "Book" ;
  ${RULES.map(([term]) => `graphql:${term} ex:${term === "locationFrom" ? "room" : "note"}`).join(" ;\n  ")} .
ex:room a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ex:Book ; rdfs:range ex:Room .
ex:note a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain ex:Book ; rdfs:range xsd:string .
ex:reading-room a ex:Room ; rdfs:label "Reading room" .
ex:atlas a ex:Book ; rdfs:label "Atlas" ; ex:note "worn" ; ex:room ex:reading-room .
`;

let stores: Store[] = [];
afterEach(() => {
  for (const store of stores) store.dispose();
  stores = [];
});

const storeOf = async (graph: string, shapes = true) => {
  const store = await createStore({
    sources: [
      { content: graph, graph: DEFINITIONS_GRAPH },
      ...(shapes
        ? [{ content: readContractShapes(), graph: DEFINITIONS_GRAPH }]
        : []),
    ],
    validation: "report",
  });
  stores.push(store);
  return store;
};

describe("the contract's shapes", () => {
  it("read as one shape per slot rule, with no unreadable shape", async () => {
    const store = await storeOf(GRAPH);
    const description = await store.describeShapes();
    const rules = description.shapes.filter((shape) =>
      shape.id.startsWith(SHAPES),
    );
    expect(rules.map((shape) => shape.id).sort()).toEqual(
      RULES.map(([, shape]) => `${SHAPES}${shape}`).sort(),
    );
    for (const [term, name] of RULES) {
      const shape = rules.find((rule) => rule.id === `${SHAPES}${name}`);
      expect(shape?.targets).toContainEqual({
        kind: "subjectsOf",
        predicate: `${GRAPHQL}${term}`,
      });
    }
    expect(store.validation?.error).toBeUndefined();
  });

  it("let a graph that states its slot rules as the contract says validate clean", async () => {
    const store = await storeOf(GRAPH);
    expect(store.validation?.results).toEqual([]);
  });

  it.each(RULES)(
    "give exactly one violation for each way of breaking graphql:%s",
    async (term, shape) => {
      const onBlank = await storeOf(`${GRAPH}\n[] graphql:${term} ex:note .`);
      expect(
        onBlank.validation?.results.map((result) => ({
          shape: result.sourceShape.value,
          component: result.component,
          focus: result.focus.termType,
          severity: result.severity,
        })),
      ).toEqual([
        {
          shape: `${SHAPES}${shape}`,
          component: `${SH}NodeKindConstraintComponent`,
          focus: "BlankNode",
          severity: `${SH}Violation`,
        },
      ]);
      const namesALiteral = await storeOf(
        `${GRAPH}\nex:Room graphql:${term} "note" .`,
      );
      expect(
        namesALiteral.validation?.results.map((result) => ({
          focus: result.focus.value,
          component: result.component,
          value: result.value?.value,
        })),
      ).toEqual([
        {
          focus: "https://shelf.example/onto#Room",
          component: `${SH}NodeKindConstraintComponent`,
          value: "note",
        },
      ]);
    },
  );

  it("leave the compiled schema exactly as it is without them", async () => {
    // The shapes target the subjects of the slot rules, never a class, so
    // they shape no field: no type, field, description or order changes.
    const without = await compile(await storeOf(GRAPH, false));
    const withShapes = await compile(await storeOf(GRAPH));
    expect(withShapes.sdl).toBe(without.sdl);
  });
});
