import { describe, expect, it } from "vitest";
import { testConfig } from "../../testing/distribution.js";
import defaults from "./defaults.js";

describe("defaults — the validated configuration of the installed distribution", () => {
  it("carries the distribution identity", () => {
    expect(defaults.name).toBe(testConfig.name);
    expect(defaults.help).toBe(testConfig.help);
    expect(defaults.issuesUrl).toBe(testConfig.issuesUrl);
  });

  it("carries the declared colophon as content (markdown body + summary)", () => {
    expect(defaults.colophon).toEqual(testConfig.colophon);
    expect(defaults.colophon?.markdown.startsWith("#")).toBe(false);
    expect(defaults.colophon?.summary?.startsWith("#")).toBe(false);
  });

  it("carries the declared packs, name and source", () => {
    expect(
      defaults.packs?.map((pack) =>
        typeof pack === "string"
          ? pack
          : { name: pack.name, source: pack.source },
      ),
    ).toEqual([
      {
        name: "@example/recipes",
        source: "git+https://example.invalid/recipes.git#main",
      },
    ]);
  });

  it("carries the declared read stories through validation, on their packs", () => {
    const storyCounts = defaults.packs?.map((pack) =>
      typeof pack === "string" ? 0 : (pack.stories?.length ?? 0),
    );
    expect(storyCounts).toEqual([2]);
  });

  it("declares no removed field — the validator would refuse to load one", () => {
    expect(defaults).not.toHaveProperty("generators");
  });

  it("carries the domain namespaces the store is built with and the CLI resolves", () => {
    expect(defaults.prefixes).toEqual({ ex: "https://example.com/recipes#" });
  });

  it("carries the declared channel and detail level", () => {
    expect(defaults.channel).toBe("normal");
    expect(defaults.detail).toBe("standard");
  });

  it("drops the distribution-only fields a config layer does not hold", () => {
    // The validator strips what is not a layer field: the editor extension is
    // the distribution's, read from it directly, never merged.
    expect(defaults).not.toHaveProperty("editorExtension");
  });
});
