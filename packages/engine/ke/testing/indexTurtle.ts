import createStore from "../src/lib/createStore.js";
import type { GraphIndex } from "../src/lib/shacl/types.js";
import { SHACL_PREFIXES } from "./fixtures.js";
import readTurtleIndex from "./shacl/readTurtleIndex.js";

/**
 * Index a Turtle graph, with the usual SHACL test prefixes declared, to
 * test code that reads a shapes graph.
 *
 * @note Impure — creates and disposes an Oxigraph store.
 */
export default async function indexTurtle(ttl: string): Promise<GraphIndex> {
  const store = await createStore({
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  try {
    return await readTurtleIndex(store);
  } finally {
    store.dispose();
  }
}
