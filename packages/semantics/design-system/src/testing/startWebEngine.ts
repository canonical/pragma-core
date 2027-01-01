import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Engine } from "@canonical/ke";
import { startEngine } from "@canonical/ke/web";

/**
 * Start `@canonical/ke`'s engine for the web under Node, from the bytes of the
 * WebAssembly it depends on, so a test can compare it with the one for Node.
 *
 * @note Impure — reads a file and starts the engine, once for the process.
 */
export default function startWebEngine(): Promise<Engine> {
  const ke = createRequire(import.meta.resolve("@canonical/ke/web"));
  return startEngine(readFileSync(ke.resolve("oxigraph/web_bg.wasm")));
}
