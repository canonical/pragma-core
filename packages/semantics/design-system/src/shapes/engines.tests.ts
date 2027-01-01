/**
 * The engines `@canonical/ke` runs on, for Node and for the web, give one graph:
 * the package's own files, read once, hold as many statements in a store of each
 * and answer the same queries alike.
 *
 * The label of a blank node changes at every load, so the queries count blank
 * nodes and never return them.
 */
import { join } from "node:path";
import {
  type ConstructResult,
  createStore,
  type SelectResult,
  type Store,
  sparql,
} from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { beforeAll, describe, expect, it } from "vitest";
import startWebEngine from "../testing/startWebEngine.js";

const PREFIXES = {
  ds: "https://ds.canonical.com/",
  owl: "http://www.w3.org/2002/07/owl#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
};

let node: Store;
let web: Store;

beforeAll(async () => {
  const sources = readSources({
    patterns: ["definitions/**/*.ttl", "data/**/*.ttl"],
    cwd: join(import.meta.dirname, "..", ".."),
  });
  node = await createStore({
    engine: await loadEngine(),
    sources,
    prefixes: PREFIXES,
  });
  web = await createStore({
    engine: await startWebEngine(),
    sources,
    prefixes: PREFIXES,
  });
});

describe("the engine for Node and the one for the web", () => {
  it("hold as many statements", () => {
    expect(node.size).toBeGreaterThan(1000);
    expect(web.size).toBe(node.size);
  });

  it.each([
    [
      "things counted by class",
      sparql`SELECT ?class (COUNT(?thing) AS ?things) WHERE {
        ?thing a ?class
      } GROUP BY ?class ORDER BY ?class`,
    ],
    [
      "the components, by name",
      sparql`SELECT ?component ?name WHERE {
        ?component a ds:Component ; ds:name ?name
      } ORDER BY ?name ?component`,
    ],
    [
      "the classes under a class, at any depth",
      sparql`SELECT ?class WHERE {
        ?class rdfs:subClassOf* ds:UIBlock
      } ORDER BY ?class`,
    ],
    [
      "an optional property",
      sparql`SELECT ?component ?special WHERE {
        ?component a ds:Component
        OPTIONAL { ?component ds:specializedBy ?special }
      } ORDER BY ?component ?special`,
    ],
    [
      "a filter by a regular expression",
      sparql`SELECT ?name WHERE {
        ?component a ds:Component ; ds:name ?name
        FILTER(REGEX(?name, "button|field", "i"))
      } ORDER BY ?name`,
    ],
    [
      "a filter by language",
      sparql`SELECT ?term ?label WHERE {
        ?term rdfs:label ?label FILTER(LANGMATCHES(LANG(?label), "en"))
      } ORDER BY ?term ?label`,
    ],
    [
      "blank nodes counted by what holds them",
      sparql`SELECT ?component (COUNT(?property) AS ?properties) WHERE {
        ?component a ds:Component ; ds:hasProperty ?property
        FILTER(ISBLANK(?property))
      } GROUP BY ?component ORDER BY ?component`,
    ],
  ])("give the same rows: %s", async (_what, query) => {
    const rows = (await node.query(query)) as SelectResult;

    expect(rows.termBindings.length).toBeGreaterThan(0);
    expect(await web.query(query)).toEqual(rows);
  });

  it("construct the same statements", async () => {
    const query = sparql`CONSTRUCT { ?block ds:tier ?tier } WHERE {
      ?block ds:tier ?tier FILTER(ISIRI(?block))
    }`;
    // A CONSTRUCT has no order.
    const readStatements = async (store: Store) =>
      ((await store.query(query)) as ConstructResult).triples
        .map(({ subject, object }) => `${subject} ${object}`)
        .sort();

    const statements = await readStatements(node);

    expect(statements.length).toBeGreaterThan(0);
    expect(await readStatements(web)).toEqual(statements);
  });

  it("answer yes and no alike", async () => {
    for (const [query, result] of [
      [
        sparql`ASK { <https://ds.canonical.com/global.component.button> a ds:Component }`,
        true,
      ],
      [
        sparql`ASK { <https://ds.canonical.com/global.component.button> a ds:Tier }`,
        false,
      ],
    ] as const) {
      expect(await node.query(query)).toEqual({ type: "ask", result });
      expect(await web.query(query)).toEqual({ type: "ask", result });
    }
  });
});
