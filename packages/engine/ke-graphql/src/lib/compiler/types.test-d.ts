import { describe, expectTypeOf, it } from "vitest";
import type {
  CompileOptions,
  CompilerResult,
  RuntimeOptions,
  SchemaOptions,
} from "./types.js";

describe("the schema options a compile states on its result", () => {
  it("cannot be written to at any depth", () => {
    expectTypeOf<
      CompilerResult["schemaOptions"]["nonNullOverrides"][string]
    >().toEqualTypeOf<readonly string[]>();
    expectTypeOf<
      CompilerResult["schemaOptions"]["mappings"][string]
    >().toEqualTypeOf<{
      readonly graphqlName?: string;
      readonly singular?: boolean;
      readonly abstract?: boolean;
      readonly embeddable?: boolean;
      readonly inverse?: { readonly graphqlName: string };
    }>();
    expectTypeOf<
      CompilerResult["schemaOptions"]["standardVocabFields"]
    >().toEqualTypeOf<{
      readonly [typeName: string]: { readonly [predicate: string]: string };
    }>();
  });

  it("are taken again by a compile as its options", () => {
    expectTypeOf<CompilerResult["schemaOptions"]>().toExtend<CompileOptions>();
  });
});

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
