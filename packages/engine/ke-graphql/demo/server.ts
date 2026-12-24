// =============================================================================
// Demo dev server — the whole TTL → GraphQL story in one runnable file:
//
//   bun run demo        (from packages/runtime/ke-graphql)
//
// Boots a ke store from demo/graph.ttl, logs what it loaded, compiles
// the schema, and serves GraphQL + GraphiQL on http://localhost:4000/graphql.
//
// demo/ is not part of the published package: it is type-checked and linted,
// but excluded from the build (tsconfig.build.json) and from the npm tarball
// (files: ["dist"]).
// =============================================================================

import { createStore, type SelectResult, sparql } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { createGraphQLHandler } from "../src/http/index.js";
import { compile } from "../src/index.js";

const port = Number(process.env.PORT ?? 4000);
const started = performance.now();

const store = await createStore({
  engine: await loadEngine(),
  sources: readSources({ patterns: ["graph.ttl"], cwd: import.meta.dirname }),
  prefixes: { lib: "https://example.org/library/" },
});

const triples = (await store.query(
  sparql`SELECT (COUNT(*) AS ?total) WHERE { ?s ?p ?o }`,
)) as SelectResult;
const subjects = (await store.query(
  sparql`SELECT (COUNT(DISTINCT ?s) AS ?total) WHERE { ?s a ?type }`,
)) as SelectResult;
console.info(
  `[ke] loaded demo/graph.ttl — ${triples.bindings[0]?.total} triples, ${subjects.bindings[0]?.total} typed subjects`,
);

// The mappings the README walks through: rename the mechanical plural on
// the inverse side of hasAuthor/authored, mark hasPublisher singular (no
// owl:FunctionalProperty in the data), and synthesize reverse fields —
// Publisher.works and Book.adaptations — that the ontology never declares.
const api = await compile(store, {
  mappings: {
    "lib:authored": { graphqlName: "works" },
    "lib:hasPublisher": { singular: true, inverse: { graphqlName: "works" } },
    "lib:adaptationOf": { inverse: { graphqlName: "adaptations" } },
  },
  incremental: true,
});
for (const diagnostic of api.diagnostics) {
  console.info(`[ke-graphql] ${diagnostic.code}: ${diagnostic.message}`);
}

const handler = createGraphQLHandler(api.schema, {
  context: () => api.createContext(store),
  graphiql: true,
  cors: true,
  incremental: true,
});

// Mounting is the host's job (the handler is path-agnostic by design):
// serve GraphQL + GraphiQL on /graphql, redirect / there, 404 the rest
// (browsers probe /favicon.ico on every visit).
Bun.serve({
  port,
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/graphql") {
      return handler(request);
    }
    if (pathname === "/") {
      return Response.redirect(`http://localhost:${port}/graphql`, 302);
    }
    return new Response(null, { status: 404 });
  },
});

const boot = (performance.now() - started).toFixed(0);
console.info(
  `[demo] schema compiled (${api.diagnostics.length} diagnostics) — ready in ${boot} ms`,
);
console.info(`[demo] GraphiQL   http://localhost:${port}/graphql`);
console.info("[demo] try:");
console.info(
  `  curl -s http://localhost:${port}/graphql -H 'content-type: application/json' \\
    -d '{"query":"{ books(first: 3) { edges { node { uri title pageCount authors { edges { node { name } } } } } } }"}'`,
);
