import { describe, expect, it } from "vitest";
import createCompileScope from "../../../testing/createCompileScope.js";
import compileCount from "./compileCount.js";

describe("compileCount", () => {
  it("counts the value nodes for the bound focus node", () => {
    const { pattern } = compileCount(createCompileScope(), (n) => `${n} < 1`);
    expect(pattern).toContain("SELECT ?f (COUNT(DISTINCT ?value) AS ?v1)");
    expect(pattern).toContain("OPTIONAL { VALUES }");
    expect(pattern).toContain("FILTER(?v1 < 1)");
  });

  it("counts only the value nodes a filter keeps", () => {
    const { pattern } = compileCount(
      createCompileScope(),
      (n) => `${n} > 2`,
      (v) => `isIRI(${v})`,
    );
    expect(pattern).toContain("OPTIONAL { VALUES FILTER(isIRI(?value)) }");
  });
});
