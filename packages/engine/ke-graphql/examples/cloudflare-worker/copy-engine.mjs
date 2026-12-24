// Copies the engine's WebAssembly beside the worker, from the Oxigraph version
// @canonical/ke depends on. Run it again after each update of @canonical/ke:
//   node copy-engine.mjs

import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";

const ke = import.meta.resolve("@canonical/ke/web");
copyFileSync(
  createRequire(ke).resolve("oxigraph/web_bg.wasm"),
  "oxigraph.wasm",
);
