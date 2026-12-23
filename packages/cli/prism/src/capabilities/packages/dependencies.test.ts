import { describe, expect, it } from "vitest";
import { checkDependencies, dependentsOf } from "./dependencies.js";

const pkg = (
  name: string,
  version: string,
  dependencies: Record<string, string> = {},
) => ({
  name,
  version,
  dependencies,
});

describe("dependencies", () => {
  it("accepts a set whose dependencies are present at fitting versions", () => {
    expect(() =>
      checkDependencies([
        pkg("a", "1.0.0", { b: "^2.0.0" }),
        pkg("b", "2.3.0"),
      ]),
    ).not.toThrow();
  });

  it("names a missing dependency and a conflicting one", () => {
    expect(() =>
      checkDependencies([pkg("a", "1.0.0", { b: "^1.0.0" })]),
    ).toThrow(/a depends on b \^1.0.0, which is not added/);
    expect(() =>
      checkDependencies([
        pkg("a", "1.0.0", { b: "^1.0.0" }),
        pkg("b", "2.0.0"),
      ]),
    ).toThrow(/a depends on b \^1.0.0, and b is 2.0.0/);
  });

  it("refuses a cycle and shows the path that closes it", () => {
    expect(() =>
      checkDependencies([
        pkg("a", "1.0.0", { b: "*" }),
        pkg("b", "1.0.0", { c: "*" }),
        pkg("c", "1.0.0", { a: "*" }),
      ]),
    ).toThrow(/cycle: a → b → c → a/);
  });

  it("handles a long chain without recursion", () => {
    const chain = Array.from({ length: 5000 }, (_, i) =>
      pkg(`p${i}`, "1.0.0", i < 4999 ? { [`p${i + 1}`]: "1.0.0" } : {}),
    );
    expect(() => checkDependencies(chain)).not.toThrow();
  });

  it("lists the dependents of a package", () => {
    expect(
      dependentsOf("b", [
        pkg("c", "1.0.0", { b: "*" }),
        pkg("a", "1.0.0", { b: "*" }),
        pkg("b", "1.0.0"),
      ]),
    ).toEqual(["a", "c"]);
  });
});
