# ke-graphql on Cloudflare Workers

Cold isolate ≈ 25–60 ms: Workers precompile the Oxigraph WASM at deploy
(instantiation ~1 ms), the extraction artifact skips Pass 1 entirely
(schema in ~5–15 ms), and the first request makes the store. That request
waits while the TTL is read, whatever it asks, so a larger graph adds to it.

Copy your graph to `graph.ttl`, write `extraction.json` from it with the
build step under [Fast boot](../../README.md#fast-boot-the-extraction-artifact),
then run `wrangler deploy`.

`wrangler.toml` runs `copy-engine.mjs` before each `wrangler dev` and
`wrangler deploy`. It copies the WebAssembly of the Oxigraph version installed
to `oxigraph.wasm`, which the worker imports, so the two always match.

Constraints: paid plan recommended (the wasm is a few MB; free tier's
compressed size limit is tight), 128 MB isolate memory (fine ≤ ~100k
triples). No compatibility flag is needed: nothing the worker imports needs a
Node module.

Make the store inside a request, as `worker.mjs` does, never in the worker's
global scope. Workers refuse random values there, and Oxigraph draws one to
load a blank node: a graph that holds any, such as an inline SHACL property
shape or an OWL list, would fail to load with `RuntimeError: unreachable`.

For 0 ms: put the Cache API in front of persisted queries
(`createPersistedManifest` + `allowArbitraryQueries: false`) — responses
are pure functions of (hash, variables) until the next deploy.
