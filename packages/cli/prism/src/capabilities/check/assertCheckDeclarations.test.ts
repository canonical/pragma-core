import { describe, expect, it } from "vitest";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { servingsCheck } from "../../testing/fixtures/example/checks.js";
import assertCheckDeclarations from "./assertCheckDeclarations.js";

/** Assert one declaration changed by `change`, second after the example. */
const assertWith = (change: Partial<CheckDeclaration>) => () =>
  assertCheckDeclarations(
    [servingsCheck, { ...servingsCheck, name: "other", ...change }],
    "a.conf.ts",
  );

/** The CONFIG_ERROR naming `field` of the second declaration. */
const refusal = (field: string, what: string) =>
  expect.objectContaining({
    code: "CONFIG_ERROR",
    message: `Invalid Distribution.checks[1].${field} in a.conf.ts: ${what}.`,
  });

describe("assertCheckDeclarations", () => {
  it("accepts well-formed declarations, a lower deadline and file bound among them", () => {
    expect(
      assertWith({ name: "shelf-life", deadline: 500, maxFileBytes: 1024 }),
    ).not.toThrow();
    expect(
      assertWith({ checker: { module: "@acme/check-kit", export: "check" } }),
    ).not.toThrow();
  });

  it.each([
    ["", "is not lowercase words joined by hyphens"],
    ["a b", "is not lowercase words joined by hyphens"],
    ["check", "is the name of the check command itself"],
    ["servings", "is declared twice"],
    ["a".repeat(59), "makes a tool name longer than 64 characters"],
  ])("refuses the name %j", (name, what) => {
    expect(assertWith({ name })).toThrow(
      refusal("name", `${JSON.stringify(name)} ${what}`),
    );
  });

  it.each([Infinity, Number.NaN, -5, 1.5, 1e12, 30_001])(
    "refuses the deadline %s",
    (deadline) => {
      expect(assertWith({ deadline })).toThrow(
        refusal(
          "deadline",
          `${String(deadline)} is not a whole number of milliseconds from 1 to 30000`,
        ),
      );
    },
  );

  it("refuses a file bound above the kernel's own", () => {
    expect(assertWith({ maxFileBytes: 2_000_000 })).toThrow(
      refusal(
        "maxFileBytes",
        "2000000 is not a whole number of bytes from 1 to 1048576",
      ),
    );
  });

  it("refuses no endings, or an empty one", () => {
    for (const endings of [[], [""]]) {
      expect(
        assertWith({ paths: { ...servingsCheck.paths, endings } }),
      ).toThrow(refusal("paths.endings", "names no ending, or an empty one"));
    }
  });

  it("refuses a checker named by anything but a package or a ./ path, and an export name", () => {
    expect(
      assertWith({ checker: { module: "../x.js", export: "check" } }),
    ).toThrow(
      refusal(
        "checker.module",
        '"../x.js" is neither a package name nor a path beginning with ./',
      ),
    );
    expect(
      assertWith({ checker: { module: "./x.js", export: "a-b" } }),
    ).toThrow(refusal("checker.export", '"a-b" is not an export name'));
  });
});
