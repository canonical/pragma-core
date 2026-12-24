// Cloudflare Worker serving the compiled graph (~25-60 ms cold isolate):
// - the extraction artifact rebuilds the schema in ~5-15 ms (no Pass 1)
// - TTL ships in the bundle as text (no filesystem on Workers)
// - Oxigraph WASM is precompiled at deploy -> instantiation ~1 ms
// - the store boots lazily: TBox queries answer before it resolves
//
// wrangler.toml needs: compatibility_flags = ["nodejs_compat"]
// Generate extraction.json with `pragma graphql build`, and copy Oxigraph's
// web_bg.wasm to oxigraph.wasm (see the README beside this file).

import { createStore } from "@canonical/ke";
import { startEngine } from "@canonical/ke/web";
import { compileFromExtraction } from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";
import artifact from "./extraction.json";
// Bundle the TTL as text (wrangler rule: type = "Text" for **/*.ttl)
import ontologyTtl from "./graph.ttl";
// Workers give a .wasm import as a compiled WebAssembly.Module
import wasm from "./oxigraph.wasm";

const result = compileFromExtraction(artifact, { loaderCache: "process" });

// Lazy store: kicked off at isolate start, awaited only by ABox resolvers.
const storeReady = startEngine(wasm).then((engine) =>
  createStore({
    engine,
    sources: [{ content: ontologyTtl }],
    prefixes: { ds: "https://ds.canonical.com/" },
  }),
);

const handler = createGraphQLHandler(result.schema, {
  context: () => result.createContext(storeReady),
  graphiql: false,
  introspection: false,
});

export default {
  fetch: (request) => handler(request),
};
