import { describe, expectTypeOf, it } from "vitest";
import type { Store, ValidationReport, ValidationResult } from "./types.js";

declare const store: Store;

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
