# ke-graphql on Cloudflare Workers

Cold isolate ≈ 25–60 ms: Workers precompile the Oxigraph WASM at deploy
(instantiation ~1 ms), the extraction artifact skips Pass 1 entirely
(schema in ~5–15 ms), and the store boots lazily — TBox/ontology queries
answer before the TTL even finishes parsing.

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

For 0 ms: put the Cache API in front of persisted queries
(`createPersistedManifest` + `allowArbitraryQueries: false`) — responses
are pure functions of (hash, variables) until the next deploy.
