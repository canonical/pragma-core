import { describe, expect, it } from "vitest";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import assertCheckNames from "./assertCheckNames.js";

/** The declarations named `names`, in order. */
const named = (...names: string[]) =>
  names.map((name) => ({ ...servingsCheck, name }));

describe("assertCheckNames", () => {
  it("accepts lowercase words joined by hyphens, each once", () => {
    expect(() =>
      assertCheckNames(named("servings", "shelf-life", "v2"), "a.conf.ts"),
    ).not.toThrow();
  });

  it.each([
    ["", "is not lowercase words joined by hyphens"],
    ["a b", "is not lowercase words joined by hyphens"],
    ["Shelf", "is not lowercase words joined by hyphens"],
    ["check", "is the name of the check command itself"],
  ])("refuses %j, naming the field", (name, problem) => {
    expect(() =>
      assertCheckNames(named("servings", name), "a.conf.ts"),
    ).toThrow(
      expect.objectContaining({
        code: "CONFIG_ERROR",
        message: `Invalid Distribution.checks[1].name in a.conf.ts: ${JSON.stringify(name)} ${problem}.`,
      }),
    );
  });

  it("refuses a name declared twice", () => {
    expect(() =>
      assertCheckNames(named("servings", "servings"), "a.conf.ts"),
    ).toThrow(/checks\[1\]\.name .*"servings" is declared twice/);
  });
});
