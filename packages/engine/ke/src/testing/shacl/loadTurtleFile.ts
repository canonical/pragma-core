import createStore from "../../lib/createStore.js";
import type { Store } from "../../lib/types.js";
import readTurtleSource from "./readTurtleSource.js";

/**
 * Load one Turtle file into a fresh store.
 *
 * @note Impure — reads the file and creates an Oxigraph store.
 */
export default function loadTurtleFile(path: string): Promise<Store> {
  return createStore({ sources: [readTurtleSource(path)] });
}
