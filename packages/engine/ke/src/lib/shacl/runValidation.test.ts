import { describe, expect, it } from "vitest";
import { SHACL_PREFIXES } from "../../testing/fixtures.js";
import { expectSelect } from "../../testing/narrow.js";
import createStore from "../createStore.js";
import { sparql } from "../sparql.js";
import type { TermBinding } from "../types.js";
import runValidation from "./runValidation.js";
import type { SelectRunner } from "./types.js";

const EX = "http://example.org/";
const SH = "http://www.w3.org/ns/shacl#";

/** A runner over a shapes graph that has no definitions graph and no reifier. */
async function createShapesRunner(ttl: string): Promise<SelectRunner> {
  const store = await createStore({
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  const triples = expectSelect(
    await store.query(sparql`SELECT ?s ?p ?o WHERE { ?s ?p ?o }`),
  );
  return (query) =>
    query.startsWith("SELECT ?s ?p ?o") ? triples.termBindings : [];
}

/** A runner that records each query and answers it with the rows given for its position. */
function createDataRunner(answers: TermBinding[][] = []) {
  const queries: string[] = [];
  const run: SelectRunner = (query) => {
    queries.push(query);
    return answers.at(queries.length - 1) ?? [];
  };
  return { queries, run };
}

const FOCUS = { termType: "NamedNode", value: `${EX}a` } as const;
const TRUE = { termType: "Literal", value: "true" } as const;

// Constraints of the shapes themselves, two inside the shapes they refer to,
// and core constraints: queries of the three kinds.
const SHAPES = `
  ex:S sh:targetNode ex:a ; sh:nodeKind sh:Literal ; sh:node ex:N ;
    sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .
  ex:N sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .
  ex:T sh:targetNode ex:a ; sh:node ex:M ;
    sh:sparql [ sh:select "SELECT $this WHERE { }" ] .
  ex:M sh:sparql [ sh:select "SELECT $this ?failure WHERE { BIND(true AS ?failure) }" ] .`;

describe("runValidation", () => {
  it("returns every query it ran with the rows the data gave it, in order", async () => {
    const shapes = await createShapesRunner(SHAPES);
    const first = [{ this: FOCUS }];
    const data = createDataRunner([first]);
    const { answers } = runValidation(data.run, shapes);
    expect(answers.map(({ compiled }) => compiled.query)).toEqual(data.queries);
    expect(answers.at(0)?.rows).toBe(first);
    expect(answers.slice(1).every(({ rows }) => rows.length === 0)).toBe(true);
  });

  it.each([
    ["failure", [{ this: FOCUS }]],
    ["sparql", [{ this: FOCUS, failure: TRUE }]],
  ] as const)(
    "throws at the first reported failure of a %s query and runs no later query",
    async (kind, rows) => {
      const shapes = await createShapesRunner(SHAPES);
      const complete = createDataRunner();
      const { answers } = runValidation(complete.run, shapes);
      const position = answers.findIndex(
        ({ compiled }) => compiled.kind === kind,
      );
      expect(position).toBeGreaterThanOrEqual(0);
      // The failing query is not the last one, so a later query could run.
      expect(position).toBeLessThan(answers.length - 1);

      const failing = createDataRunner([
        ...Array.from({ length: position }, () => []),
        [...rows],
      ]);
      expect(() => runValidation(failing.run, shapes)).toThrow(
        "SHACL: a SPARQL constraint reported a failure",
      );
      expect(failing.queries).toEqual(complete.queries.slice(0, position + 1));
    },
  );

  it("keeps the disallowed severities it was called with", async () => {
    const shapes = await createShapesRunner(SHAPES);
    const conformanceDisallows = [`${SH}Violation`];
    const run = runValidation(createDataRunner().run, shapes, {
      conformanceDisallows,
    });
    conformanceDisallows.push(`${SH}Warning`);
    expect(run.conformanceDisallows).toEqual([`${SH}Violation`]);
    expect(run.disallowed(`${SH}Violation`)).toBe(true);
    expect(run.disallowed(`${SH}Warning`)).toBe(false);
  });
});
