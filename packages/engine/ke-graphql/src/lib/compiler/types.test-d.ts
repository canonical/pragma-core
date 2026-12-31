import { describe, expectTypeOf, it } from "vitest";
import type { RawExtraction } from "../shared/index.js";
import type { deserializeExtraction, serializeExtraction } from "./artifact.js";
import type {
  CompileOptions,
  CompilerResult,
  DeepReadonly,
  RuntimeOptions,
  SchemaOptions,
  SerializedExtraction,
} from "./types.js";

/** What a compile states of its schema, and an artifact after it. */
type Stated = {
  extraction: RawExtraction;
  readonly schemaOptions: DeepReadonly<Required<SchemaOptions>>;
  readonly extensionDefinitions: Readonly<Record<string, string>>;
};

describe("what a compile states of its schema", () => {
  it("is every schema option and what its extensions define", () => {
    expectTypeOf<
      Pick<
        CompilerResult,
        "extraction" | "schemaOptions" | "extensionDefinitions"
      >
    >().toEqualTypeOf<Stated>();
  });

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

  it("is taken again by a compile as its options", () => {
    expectTypeOf<CompilerResult["schemaOptions"]>().toExtend<CompileOptions>();
  });

  it("is all that serializeExtraction takes beside the sources hash", () => {
    expectTypeOf<Parameters<typeof serializeExtraction>>().toEqualTypeOf<
      [compiled: Stated, sourcesHash: string]
    >();
  });

  it("is in an artifact with no option left out, and is read from it so", () => {
    expectTypeOf<SerializedExtraction["options"]>().toEqualTypeOf<
      Required<SchemaOptions>
    >();
    expectTypeOf<SerializedExtraction["extensionDefinitions"]>().toEqualTypeOf<
      Record<string, string>
    >();
    expectTypeOf<ReturnType<typeof deserializeExtraction>>().toEqualTypeOf<{
      extraction: RawExtraction;
      sourcesHash: string;
      options: Required<SchemaOptions>;
      extensionDefinitions: Record<string, string>;
    }>();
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
