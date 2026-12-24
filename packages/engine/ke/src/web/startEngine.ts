import * as oxigraph from "oxigraph/web.js";
import type { Engine } from "../lib/types.js";

// Oxigraph publishes an ES module without saying so in its manifest, so the
// compiler reads its default export as one of a CommonJS module, one level
// too deep.
const start = oxigraph.default as unknown as typeof oxigraph.default.default;

/** The start that is pending or done; undefined before one and after a failure. */
let started: Promise<Engine> | undefined;

/**
 * Start the engine `createStore()` runs on, from Oxigraph's build for the
 * web and the WebAssembly the caller names. It runs in a browser and in a
 * worker.
 *
 * The engine starts once. A call made while a start is pending shares it, its
 * failure included, and a call made after it is done gives the engine already
 * started: neither reads its argument. A promise passed to such a call is not
 * awaited: its request has already gone out, its answer is left unread, and
 * its rejection is the caller's to handle. A start that fails leaves no
 * engine, so the next call starts again with its own argument.
 *
 * @param input - Oxigraph's `web_bg.wasm`, of the version installed beside
 *   this package: its address, a request for it, the answer that holds it,
 *   its bytes, or the module compiled from them. An answer served as
 *   `application/wasm` is compiled while it arrives.
 * @returns The engine, for `createStore({ engine })`.
 * @note Impure — fetches when given an address or a request, and holds the
 *   started engine: Oxigraph keeps one WebAssembly memory for the whole
 *   module, and a second start would replace the memory every store lives in.
 * @throws When the WebAssembly cannot be fetched or compiled.
 *
 * @example
 * ```ts
 * import { createStore } from "@canonical/ke";
 * import { startEngine } from "@canonical/ke/web";
 *
 * const store = await createStore({
 *   engine: await startEngine("/oxigraph.wasm"),
 *   sources: [{ content: "<urn:a> <urn:b> <urn:c> ." }],
 * });
 * ```
 */
export default function startEngine(
  input:
    | string
    | URL
    | Request
    | Response
    | Promise<Response>
    | ArrayBuffer
    | ArrayBufferView<ArrayBuffer>
    | WebAssembly.Module,
): Promise<Engine> {
  started ??= start({ module_or_path: input }).then(
    // The engine is the Oxigraph module itself.
    () => oxigraph as unknown as Engine,
    (error) => {
      started = undefined;
      throw error;
    },
  );
  return started;
}
