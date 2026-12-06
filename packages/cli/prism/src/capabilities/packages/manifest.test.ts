import { describe, expect, it } from "vitest";
import { manifestTemplate, parseManifest } from "./manifest.js";

const read = (raw: unknown) => parseManifest(raw, "prism.json");

describe("prism.json", () => {
  it("needs only a name and a version, and defaults the three folders", () => {
    expect(read({ name: "@org/terms", version: "1.2.0" })).toEqual({
      name: "@org/terms",
      version: "1.2.0",
      definitions: "definitions",
      data: "data",
      skills: "skills",
      dependencies: {},
    });
  });

  it("round-trips what init writes", () => {
    expect(read(JSON.parse(manifestTemplate("my-terms"))).name).toBe(
      "my-terms",
    );
  });

  it("refuses an unknown key rather than ignoring it", () => {
    expect(() => read({ name: "a", version: "1.0.0", scripts: {} })).toThrow(
      /"scripts" is not a manifest key/,
    );
  });

  it("refuses a check: a package brings definitions, data and skills only", () => {
    expect(() =>
      read({ name: "a", version: "1.0.0", checks: [{ name: "spell" }] }),
    ).toThrow(/"checks" is not a manifest key/);
  });

  it("refuses wrong types and names every problem at once", () => {
    expect(() =>
      read({ name: 7, version: [], data: 3, dependencies: [] }),
    ).toThrow(
      /"name" must be a string.*"version" must be a string.*"data" must be a string.*"dependencies" must be an object/,
    );
  });

  it.each(["../evil", "/etc", "a/b/c", ".hidden", "UPPER", "a b"])(
    "refuses the name %j, which is a path or not a package name",
    (name) => {
      expect(() => read({ name, version: "1.0.0" })).toThrow(
        /is not a package name/,
      );
    },
  );

  it.each(["../outside", "/etc", ".", "a/../../b", "a\\b"])(
    "refuses a folder %j that points outside the package",
    (folder) => {
      expect(() =>
        read({ name: "a", version: "1.0.0", definitions: folder }),
      ).toThrow(/"definitions"/);
    },
  );

  it("refuses a dependency without a range, on a bad name, or on itself", () => {
    expect(() =>
      read({ name: "a", version: "1.0.0", dependencies: { b: "latest" } }),
    ).toThrow(/needs a version range/);
    expect(() =>
      read({ name: "a", version: "1.0.0", dependencies: { "../b": "1.0.0" } }),
    ).toThrow(/is not a package name/);
    expect(() =>
      read({ name: "a", version: "1.0.0", dependencies: { a: "1.0.0" } }),
    ).toThrow(/is the package itself/);
  });

  it("refuses a non-object and a version that is not semver", () => {
    expect(() => read([])).toThrow(/one JSON object/);
    expect(() => read({ name: "a", version: "v1" })).toThrow(
      /not a semantic version/,
    );
  });
});
