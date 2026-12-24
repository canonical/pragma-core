import { describe, expectTypeOf, it } from "vitest";
import type { CompileOptions, RuntimeOptions, SchemaOptions } from "./types.js";

describe("the options of a compile", () => {
  it("are ten that shape the schema and four of its run", () => {
    expectTypeOf<keyof SchemaOptions>().toEqualTypeOf<
      | "mappings"
      | "relay"
      | "incremental"
      | "nonNullOverrides"
      | "mode"
      | "prefixing"
      | "validationReport"
      | "provider"
      | "revision"
      | "standardVocabFields"
    >();
    expectTypeOf<keyof RuntimeOptions>().toEqualTypeOf<
      "extensions" | "onRuntimeWarning" | "loaderCache" | "processCacheSize"
    >();
    expectTypeOf<CompileOptions>().toEqualTypeOf<
      SchemaOptions & RuntimeOptions
    >();
  });
});
