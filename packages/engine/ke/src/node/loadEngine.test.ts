import { expect, it } from "vitest";
import createStore from "../lib/createStore.js";
import loadEngine from "./loadEngine.js";

it("gives an engine a store runs on, the same at every call", async () => {
  const engine = await loadEngine();

  const store = await createStore({
    engine,
    sources: [{ content: "<urn:a> <urn:b> <urn:c> ." }],
  });
  expect(store.size).toBe(1);
  expect(await loadEngine()).toBe(engine);
});
