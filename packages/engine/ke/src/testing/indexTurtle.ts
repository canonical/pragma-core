import createStore from "../lib/createStore.js";
import type { GraphIndex } from "../lib/shacl/types.js";
import loadEngine from "../node/loadEngine.js";
import { SHACL_PREFIXES } from "./fixtures.js";
import readTurtleIndex from "./shacl/readTurtleIndex.js";

/**
 * Index a Turtle graph, with the usual SHACL test prefixes declared, to
 * test code that reads a shapes graph.
 *
 * @note Impure — creates an Oxigraph store, and releases it.
 */
export default async function indexTurtle(ttl: string): Promise<GraphIndex> {
  using store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  // Awaited here: the store is released when this block ends.
  return await readTurtleIndex(store);
}
