import { afterAll, describe, expect, it } from "vitest";
import createStore from "./createStore.js";
import type { Store } from "./types.js";

// A store's graph lives in the WebAssembly memory of Oxigraph, which Oxigraph
// keeps to itself. The process counts it in its resident set size, with
// everything else it holds; Node 24.22 counts it as external memory as well,
// and Node 26.14 does not. These tests read its size itself: they record the
// memory of every WebAssembly instance made from here on, and Oxigraph makes
// its one instance when the first store below is made.
const memories: WebAssembly.Memory[] = [];
const Instance = WebAssembly.Instance;
WebAssembly.Instance = class extends Instance {
  constructor(...args: ConstructorParameters<typeof Instance>) {
    super(...args);
    for (const exported of Object.values(this.exports)) {
      if (exported instanceof WebAssembly.Memory) memories.push(exported);
    }
  }
};

afterAll(() => {
  WebAssembly.Instance = Instance;
});

/** The size of Oxigraph's memory, in bytes. It grows and never shrinks. */
function engineMemory(): number {
  expect(memories).toHaveLength(1);
  return (memories[0] as WebAssembly.Memory).buffer.byteLength;
}

/** A store of 800 nodes that validates itself, with a result for each node. */
async function makeValidatingStore(): Promise<Store> {
  const lines = [
    "@prefix ex: <http://example.org/> . @prefix sh: <http://www.w3.org/ns/shacl#> .",
    'ex:S a sh:NodeShape ; sh:targetClass ex:C ; sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:message "a name is required"@en ] .',
  ];
  for (let i = 0; i < 800; i++) lines.push(`ex:s${i} a ex:C .`);
  const store = await createStore({
    sources: [{ content: lines.join("\n") }],
    validation: "report",
  });
  expect(store.validation?.results).toHaveLength(800);
  return store;
}

/** The N-Triples text of 40,000 triples. */
function writeLargeGraph(): string {
  const lines: string[] = [];
  for (let i = 0; i < 20000; i++) {
    lines.push(
      `<http://example.org/s${i}> <http://example.org/p> "a value long enough to weigh ${i}" .`,
      `<http://example.org/s${i}> <http://example.org/q> <http://example.org/o${i % 97}> .`,
    );
  }
  return lines.join("\n");
}

/** A store of 40,000 triples. */
async function makeLargeStore(): Promise<Store> {
  const store = await createStore({
    sources: [{ content: writeLargeGraph(), format: "ntriples" }],
  });
  expect(store.size).toBe(40000);
  return store;
}

const pending = new Set<symbol>();
const finalizers = new FinalizationRegistry<symbol>((key) => {
  pending.delete(key);
});

/** Have the finalizer of `value` take the key this returns out of `pending`. */
function watch(value: object): symbol {
  const key = Symbol();
  pending.add(key);
  finalizers.register(value, key);
  return key;
}

/**
 * Force collections, a turn of the event loop apart, until the finalizer of
 * what `key` watches has run. A value that something still holds is never
 * collected, so this gives up after a hundred collections; one or two do.
 */
async function collect(key: symbol): Promise<void> {
  if (typeof gc !== "function") {
    throw new Error("These tests force collections: run Node with --expose-gc");
  }
  for (let forced = 0; pending.has(key); forced++) {
    if (forced === 100) {
      throw new Error("Not collected: something still holds the store");
    }
    gc();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Make a store, drop it, and wait until Oxigraph has freed it.
 *
 * Oxigraph frees a store in a finalizer of its own, which nothing outside it
 * can see. What can be seen is a finalizer of this file's: the first wait is
 * for the one of the store, which says the store was collected, and the
 * second for the one of an object made after that. V8 has been seen to run
 * finalizers in the order of the collections that left them, which nothing
 * guarantees: where it does, Oxigraph's has run when the second has. Where
 * it did not, the store would be freed later and the test below would fail,
 * not pass by mistake.
 */
async function makeAndFree(make: () => Promise<object>): Promise<void> {
  await collect(await (async () => watch(await make()))());
  await collect(watch({}));
}

/**
 * Make stores one after another, each freed before the next is made, and
 * give what the first grows Oxigraph's memory by, and what `count` more grow
 * it by once a few have settled it.
 */
async function growthAcross(
  count: number,
  make: () => Promise<object>,
): Promise<{ first: number; rest: number }> {
  // A small store loads Oxigraph, so that there is a memory to read.
  await makeAndFree(() =>
    createStore({ sources: [{ content: "<urn:a> <urn:b> <urn:c> ." }] }),
  );
  const empty = engineMemory();
  await makeAndFree(make);
  const first = engineMemory() - empty;
  for (let i = 0; i < 3; i++) await makeAndFree(make);
  const settled = engineMemory();
  for (let i = 0; i < count; i++) await makeAndFree(make);
  return { first, rest: engineMemory() - settled };
}

// A store that is only dropped is freed too, later: Oxigraph frees its part
// of the memory in a finalizer, once the store has been collected, and the
// next store takes the place it left. Nothing says when a store is collected,
// so this test forces it: each store is dropped and freed before the next is
// made, and the memory then has no reason to grow after the first few. All
// the later stores together must grow it by less than the first one did.
// Stores that are held, by a caller or by ke, each take a place of their own,
// and twelve of either kind grow the memory by many times as much.
//
// The two kinds are held in one test because their order matters: the place
// the larger stores leave free would hold all the smaller ones, freed or not,
// so the smaller ones come first. For the same reason this test comes before
// the others of this file, which make large stores: after them its first
// store would find its place already made, and the test would fail.
describe("A collected store's memory", () => {
  it("is taken by the next store, for stores that validate themselves and for stores of 40,000 triples", async () => {
    const validating = await growthAcross(12, makeValidatingStore);

    expect(validating.first).toBeGreaterThan(0);
    expect(validating.rest).toBeLessThan(validating.first);

    const large = await growthAcross(12, makeLargeStore);

    expect(large.first).toBeGreaterThan(0);
    expect(large.rest).toBeLessThan(large.first);
  }, 120_000);
});

// A released store's part of the memory is free at once, and the next store
// takes it. Nothing is collected here and the event loop is not given a turn
// for a finalizer: after one store has made its place, the stores that
// follow, each released before the next is made, do not grow the memory by a
// byte, whatever the tests before them left free. Thirty stores of 40,000
// triples that were only dropped would grow it by several times the size of
// one, until a collection came.
describe("A released store's memory", () => {
  it("is taken by the next store of 40,000 triples, with no collection", async () => {
    (await makeLargeStore())[Symbol.dispose]();
    const settled = engineMemory();

    for (let i = 0; i < 30; i++) (await makeLargeStore())[Symbol.dispose]();

    expect(engineMemory() - settled).toBe(0);
  }, 60_000);

  it("is taken by the next store that validates itself, with no collection", async () => {
    (await makeValidatingStore())[Symbol.dispose]();
    const settled = engineMemory();

    for (let i = 0; i < 30; i++) {
      (await makeValidatingStore())[Symbol.dispose]();
    }

    expect(engineMemory() - settled).toBe(0);
  }, 60_000);

  it("is taken by the next store declared with using, with no collection", async () => {
    const makeInBlock = async () => {
      using store = await makeLargeStore();
      return store.size;
    };
    await makeInBlock();
    const settled = engineMemory();

    for (let i = 0; i < 30; i++) await makeInBlock();

    expect(engineMemory() - settled).toBe(0);
  }, 60_000);

  it("is taken by the next store when a source fails to load, with no collection", async () => {
    // The last line is not N-Triples: the graph is loaded up to it, and
    // createStore() returns no store that could be released.
    const content = `${writeLargeGraph()}\nnot a triple`;
    const failToMake = () =>
      expect(
        createStore({ sources: [{ content, format: "ntriples" }] }),
      ).rejects.toThrow();
    await failToMake();
    const settled = engineMemory();

    for (let i = 0; i < 30; i++) await failToMake();

    expect(engineMemory() - settled).toBe(0);
  }, 60_000);
});

// A source that names its graph has Oxigraph make an object for the name,
// apart from the store: releasing the store does not free it, so it is freed
// when its source has loaded or has failed to. Left in the memory, the names
// made here would take more room than the whole memory has when these tests
// start, so it would grow by megabytes whatever the tests before them left
// free. Freed, they leave it where it was, but for a page or two: the
// allocator has been seen to take one more page of 64 KiB some tens of stores
// after the first, once, when a test runs alone. The tests hold the growth
// under a mebibyte, far above the one and far below the other.
const SETTLING = 1024 * 1024;

describe("The memory of a source's graph name", () => {
  it("is free once the source has loaded, with no collection", async () => {
    const sources = Array.from({ length: 1000 }, (_, i) => ({
      content: "<urn:a> <urn:b> <urn:c> .",
      graph: `http://example.org/graph/${i}`,
    }));
    const makeNamedGraphs = async () => {
      using store = await createStore({ sources });
      return store.size;
    };
    expect(await makeNamedGraphs()).toBe(1000);
    const settled = engineMemory();

    for (let i = 0; i < 600; i++) await makeNamedGraphs();

    expect(engineMemory() - settled).toBeLessThan(SETTLING);
  }, 120_000);

  it("is free once the source has failed to load, with no collection", async () => {
    const failToMake = () =>
      expect(
        createStore({
          sources: [{ content: "not a triple", graph: "http://example.org/g" }],
        }),
      ).rejects.toThrow();
    await failToMake();
    const settled = engineMemory();

    for (let i = 0; i < 150_000; i++) await failToMake();

    expect(engineMemory() - settled).toBeLessThan(SETTLING);
  }, 120_000);
});
