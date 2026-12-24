import { describe, expectTypeOf, it } from "vitest";
import compileFromExtraction from "./compileFromExtraction.js";
import type { CompileOptions, RuntimeOptions, SchemaOptions } from "./types.js";

/** What compileFromExtraction accepts as its options. */
type Accepted = NonNullable<Parameters<typeof compileFromExtraction>[1]>;

/**
 * The schema options that Accepted takes in a variable, beside a run-time
 * option: without one, no field in common would be enough for a refusal.
 */
type AcceptedSchemaFields = {
  [Field in keyof SchemaOptions]-?: Required<Pick<SchemaOptions, Field>> &
    Pick<RuntimeOptions, "loaderCache"> extends Accepted
    ? Field
    : never;
}[keyof SchemaOptions];

declare const compileOptions: CompileOptions;
declare const runtimeOptions: RuntimeOptions;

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

describe("compileFromExtraction", () => {
  it("takes every run-time option", () => {
    compileFromExtraction("", { extensions: {} });
    compileFromExtraction("", { onRuntimeWarning: () => {} });
    compileFromExtraction("", { loaderCache: "process" });
    compileFromExtraction("", { processCacheSize: 10 });
    compileFromExtraction("", runtimeOptions);
  });

  it("refuses every option that shapes the schema", () => {
    // @ts-expect-error: the artifact holds `mappings`
    compileFromExtraction("", { loaderCache: "process", mappings: {} });
    // @ts-expect-error: the artifact holds `relay`
    compileFromExtraction("", { loaderCache: "process", relay: false });
    // @ts-expect-error: the artifact holds `incremental`
    compileFromExtraction("", { loaderCache: "process", incremental: true });
    // @ts-expect-error: the artifact holds `nonNullOverrides`
    compileFromExtraction("", { loaderCache: "process", nonNullOverrides: {} });
    // @ts-expect-error: the artifact holds `mode`
    compileFromExtraction("", { loaderCache: "process", mode: "auto" });
    // @ts-expect-error: the artifact holds `prefixing`
    compileFromExtraction("", { loaderCache: "process", prefixing: "all" });
    // @ts-expect-error: the artifact holds `validationReport`
    compileFromExtraction("", { processCacheSize: 10, validationReport: true });
    // @ts-expect-error: the artifact holds `provider`
    compileFromExtraction("", { loaderCache: "process", provider: "p" });
    // @ts-expect-error: the artifact holds `revision`
    compileFromExtraction("", { loaderCache: "process", revision: "r" });
    // @ts-expect-error: the artifact holds `standardVocabFields`
    compileFromExtraction("", { extensions: {}, standardVocabFields: {} });
  });

  it("refuses them in a variable too, where no excess property check runs", () => {
    expectTypeOf<AcceptedSchemaFields>().toBeNever();
    // @ts-expect-error: a CompileOptions may hold options that shape the schema
    compileFromExtraction("", compileOptions);
  });
});
