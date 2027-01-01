import createStore from "../../lib/createStore.js";
import type { Store } from "../../lib/types.js";
import loadEngine from "../../node/loadEngine.js";
import readTurtleSource from "./readTurtleSource.js";

/**
 * Load one Turtle file into a fresh store.
 *
 * @note Impure — reads the file and creates an Oxigraph store.
 */
export default async function loadTurtleFile(path: string): Promise<Store> {
  return createStore({
    engine: await loadEngine(),
    sources: [readTurtleSource(path)],
  });
}
