// Cloudflare Worker serving the compiled graph (~25-60 ms cold isolate):
// - the extraction artifact rebuilds the schema in ~5-15 ms (no Pass 1)
// - TTL ships in the bundle as text (no filesystem on Workers)
// - Oxigraph WASM is precompiled at deploy -> instantiation ~1 ms
// - the first request makes the store, and waits for it to read the TTL
//
// README.md says how to write the imported extraction.json. wrangler.toml
// copies Oxigraph's web_bg.wasm to oxigraph.wasm.

import { createStore } from "@canonical/ke";
import { startEngine } from "@canonical/ke/web";
import { compileFromExtraction } from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";
import artifact from "./extraction.json";
// Bundle the TTL as text (wrangler rule: type = "Text" for **/*.ttl)
import ontologyTtl from "./graph.ttl";
// Workers give a .wasm import as a compiled WebAssembly.Module
import wasm from "./oxigraph.wasm";

// The artifact states the schema options it was compiled with. Were it compiled
// with `extensions`, they would be passed here again: a boot without them throws.
const result = compileFromExtraction(artifact, { loaderCache: "process" });

// The store is started by the first request. Not started here, in the global
// scope: Workers refuse random values outside a request, and Oxigraph draws one
// to load a blank node, so a graph that holds any (an inline SHACL property
// shape, an OWL list) would fail to load.
let store;
const startStore = () => {
  store ??= startEngine(wasm).then((engine) =>
    createStore({
      engine,
      sources: [{ content: ontologyTtl }],
      prefixes: { ds: "https://ds.canonical.com/" },
    }),
  );
  return store;
};

const handler = createGraphQLHandler(result.schema, {
  // The store itself, not its promise: only contexts made over a store share
  // the "process" caches.
  context: async () => result.createContext(await startStore()),
  graphiql: false,
  introspection: false,
});

export default {
  fetch: (request) => handler(request),
};
