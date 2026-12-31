// =============================================================================
// What is remembered of an execution, by the object it answered, and read
// back for that object alone.
// =============================================================================

import { buildSchema, parse } from "graphql";
import { describe, expect, it } from "vitest";
import executionRecord from "./executionRecord.js";

const operation = {
  schema: buildSchema("type Query { title: String }"),
  document: parse("{ title }"),
};

describe("executionRecord", () => {
  it("returns the result it was given, unchanged", () => {
    const result = Object.freeze({ data: { title: "T" } });

    expect(executionRecord.add(result, { operation })).toBe(result);
    expect(result).toEqual({ data: { title: "T" } });
  });

  it("replaces a member that is recorded again", () => {
    const result = { data: null };

    executionRecord.add(result, { operation: { ...operation } });
    executionRecord.add(result, { operation });

    expect(executionRecord.read(result).operation).toBe(operation);
  });

  it("reads nothing for a result that was not recorded, nor for a copy of one that was", () => {
    const result = executionRecord.add({ data: null }, { operation });

    expect(executionRecord.read({ data: null })).toEqual({});
    expect(executionRecord.read({ ...result })).toEqual({});
  });
});
