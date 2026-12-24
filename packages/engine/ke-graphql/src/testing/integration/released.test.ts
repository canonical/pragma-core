// =============================================================================
// A store released while a schema still serves it (`store[Symbol.dispose]()`,
// or the end of the `using` block that declared it): every read of its graph
// answers ke's own error, which names the store as released, at the field
// that asked for it; what was recorded when the store was made is still
// answered, the gate's refusal included; and no schema compiles from it.
// =============================================================================

import {
  createStore,
  DEFINITIONS_GRAPH,
  type ValidationMode,
} from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import type { ExecutionResult } from "graphql";
import { describe, expect, it } from "vitest";
import { compile } from "../../lib/compiler/index.js";
import { executeLocal } from "../../lib/execution/index.js";
import { STORE_NOT_CONFORMING, storeRefusal } from "../../lib/gate/index.js";

const DEFINITIONS = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:Doc a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .

ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ;
    sh:message "A document needs a title." ] .
`;
const GOOD = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" .
`;
const BROKEN = `${DEFINITIONS}
ex:d1 a ex:Doc ; ex:title "One" .
ex:d2 a ex:Doc .
`;

const RELEASED = /^ke: cannot read query\(\) of a released store: /;

/** A schema compiled from a store of `ttl`, and the store released under it. */
const bootReleased = async (ttl: string, validation: ValidationMode) => {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: ttl, graph: DEFINITIONS_GRAPH }],
    validation,
  });
  const api = await compile(store);
  store[Symbol.dispose]();
  return {
    store,
    run: (source: string) =>
      executeLocal({
        schema: api.schema,
        source,
        contextValue: api.createContext(store),
      }) as Promise<ExecutionResult>,
  };
};

describe("a released store", () => {
  it("answers each read of its graph with the error that names it as released", async () => {
    const { run } = await bootReleased(GOOD, "report");

    const list = await run("{ docs { edges { node { uri title } } } }");
    expect(list.data).toBeNull();
    expect(list.errors).toHaveLength(1);
    expect(list.errors?.[0]?.message).toMatch(RELEASED);
    expect(list.errors?.[0]?.path).toEqual(["docs"]);

    const one = await run('{ doc(uri: "http://example.org/d1") { title } }');
    expect(one.data).toEqual({ doc: null });
    expect(one.errors).toHaveLength(1);
    expect(one.errors?.[0]?.message).toMatch(RELEASED);

    const found = await run(
      '{ search(text: "One") { edges { node { uri } } } }',
    );
    expect(found.errors).toHaveLength(1);
    expect(found.errors?.[0]?.message).toMatch(RELEASED);
  });

  it("still answers what was recorded when it was made, and the schema itself", async () => {
    const { run } = await bootReleased(BROKEN, "report");

    const report = await run(
      "{ validation { violationFree results(first: 5) { edges { node { focusUri message } } } } }",
    );
    expect(report.errors).toBeUndefined();
    expect(report.data).toEqual({
      validation: {
        violationFree: false,
        results: {
          edges: [
            {
              node: {
                focusUri: "http://example.org/d2",
                message: "A document needs a title.",
              },
            },
          ],
        },
      },
    });

    const introspection = await run("{ __schema { queryType { name } } }");
    expect(introspection.errors).toBeUndefined();

    // The subject of a result is an entity, and loading it reads the graph.
    const subject = await run(
      "{ validation { results { edges { node { focusUri focus { uri } } } } } }",
    );
    expect(subject.errors).toHaveLength(1);
    expect(subject.errors?.[0]?.message).toMatch(RELEASED);
    expect(subject.errors?.[0]?.path).toEqual([
      "validation",
      "results",
      "edges",
      0,
      "node",
      "focus",
    ]);
  });

  it("is refused as it was while it lived, when it enforces its shapes and has a violation", async () => {
    const { run, store } = await bootReleased(BROKEN, "enforce");

    // The gate reads the recorded run, never the graph.
    expect(storeRefusal(store)).toMatchObject({ reason: "violations" });
    const refused = await run("{ docs { edges { node { uri } } } }");
    expect(refused.data).toBeUndefined();
    expect(refused.errors).toHaveLength(1);
    expect(refused.errors?.[0]?.extensions?.code).toBe(STORE_NOT_CONFORMING);
  });

  it("compiles no schema, and the error names the release", async () => {
    const { store } = await bootReleased(GOOD, "off");

    await expect(compile(store)).rejects.toThrow(
      /ke: cannot read query\(\) of a released store: /,
    );
  });
});
