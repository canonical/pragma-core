import {
  createStore,
  DEFINITIONS_GRAPH,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { type CompilerResult, compile } from "../lib/compiler/index.js";

/**
 * A live store with `ttl` in its definitions graph, and the schema compiled
 * from it. Internal test support, never shipped in dist.
 */
export default async function bootStore(
  ttl: string,
  options: { incremental: boolean; validation?: ValidationMode },
): Promise<{ store: Store; api: CompilerResult }> {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: ttl, graph: DEFINITIONS_GRAPH }],
    validation: options.validation,
  });
  const api = await compile(store, { incremental: options.incremental });
  return { store, api };
}
