import { describe, expectTypeOf, it } from "vitest";
import type createStore from "./createStore.js";
import type {
  Engine,
  Source,
  Store,
  ValidationReport,
  ValidationResult,
} from "./types.js";

declare const store: Store;
declare const engine: Engine;
declare const create: typeof createStore;

describe("Store", () => {
  it("ties the recorded run to the validation mode", () => {
    if (store.validationMode === "off") {
      expectTypeOf(store.validation).toEqualTypeOf<undefined>();
    } else {
      expectTypeOf(store.validation).toEqualTypeOf<ValidationReport>();
    }
  });

  it("is a Disposable, which a using declaration takes", () => {
    expectTypeOf<Store>().toExtend<Disposable>();
    expectTypeOf(store[Symbol.dispose]).toEqualTypeOf<() => void>();
  });
});

describe("ValidationReport", () => {
  it("holds its results as a read-only list", () => {
    expectTypeOf<ValidationReport["results"]>().toEqualTypeOf<
      readonly ValidationResult[]
    >();
  });
});

// Each refusal stands beside a call that differs from it in one thing and is
// accepted, so it cannot be refused for another reason.

describe("createStore", () => {
  const sources: Source[] = [{ content: "" }];

  it("needs an engine", () => {
    create({ engine, sources });
    // @ts-expect-error -- no engine
    create({ sources });
  });

  it("takes as engine only what an entry of the package gave", () => {
    create({ engine, sources });
    // @ts-expect-error -- an object that is no engine
    create({ engine: {}, sources });
  });

  it("takes sources as text, not as paths", () => {
    create({ engine, sources: [{ content: "" }] });
    // @ts-expect-error -- a path
    create({ engine, sources: ["./ontology.ttl"] });
    // @ts-expect-error -- patterns of files
    create({ engine, sources: [{ patterns: ["*.ttl"] }] });
  });

  it("takes a source's name as its label", () => {
    create({ engine, sources: [{ content: "", label: "a.ttl" }] });
    // @ts-expect-error -- a source has no path
    create({ engine, sources: [{ content: "", path: "a.ttl" }] });
  });

  it("has no directory to start from", () => {
    create({ engine, sources });
    // @ts-expect-error -- a store reads no file
    create({ engine, sources, cwd: "/" });
  });
});

describe("Store.validate", () => {
  it("takes shapes as text, not as paths", () => {
    store.validate({ shapes: [{ content: "" }] });
    // @ts-expect-error -- a path
    store.validate({ shapes: ["./shapes.ttl"] });
  });
});
