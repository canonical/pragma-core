// Copies the engine's WebAssembly beside the worker, from the Oxigraph version
// installed beside @canonical/ke. The [build] command of wrangler.toml runs it
// before each build of the worker, so the copy matches after every install.

import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";

const ke = import.meta.resolve("@canonical/ke/web");
copyFileSync(
  createRequire(ke).resolve("oxigraph/web_bg.wasm"),
  "oxigraph.wasm",
);
