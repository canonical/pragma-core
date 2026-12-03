import { describe, expect, it } from "vitest";
import createCompileScope from "../../../testing/createCompileScope.js";
import compileValueFilter from "./compileValueFilter.js";

describe("compileValueFilter", () => {
  it("filters the value nodes and reports each as the value", () => {
    expect(
      compileValueFilter(createCompileScope(), (v) => `isIRI(${v})`),
    ).toEqual({
      pattern: "VALUES FILTER(isIRI(?value))",
      value: "?value",
    });
  });
});
