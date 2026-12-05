import { Parser } from "n3";
import { describe, expect, it } from "vitest";
import {
  compareValueSets,
  listFamilies,
  listResolverModifiers,
  toSnakeCase,
} from "./modifierAxes.js";

const PREFIXES = `@prefix ds: <https://ds.canonical.com/>.
@prefix dt: <https://dt.canonical.com/>.
@prefix w3c-tokens: <https://dt.canonical.com/w3c-tokens/>.
`;

/** Parse a Turtle fragment written with the ds:, dt: and w3c-tokens: prefixes. */
function parse(turtle: string) {
  return new Parser().parse(`${PREFIXES}${turtle}`);
}

/** A value set, with its values given as an array. */
function set(name: string, values: string[]) {
  return { name, values: new Set(values) };
}

describe("modifierAxes", () => {
  describe("toSnakeCase", () => {
    it("converts a camelCase resolver name to an IRI segment", () => {
      expect(toSnakeCase("inProgress")).toBe("in_progress");
      expect(toSnakeCase("colorVision")).toBe("color_vision");
    });

    it("leaves a lowercase name as it is", () => {
      expect(toSnakeCase("layer1")).toBe("layer1");
    });
  });

  describe("listFamilies", () => {
    it("lists each family with the segments of its values", () => {
      const quads = parse(`
        ds:global.modifier_family.lifecycle a ds:ModifierFamily;
          ds:hasModifier ds:global.modifier.planned, ds:global.modifier.in_progress.
      `);
      expect(listFamilies(quads)).toEqual([
        set("lifecycle", ["planned", "in_progress"]),
      ]);
    });

    it("lists a family without values with an empty set", () => {
      const quads = parse(
        "ds:global.modifier_family.theme a ds:ModifierFamily.",
      );
      expect(listFamilies(quads)).toEqual([set("theme", [])]);
    });

    it("ignores values of a subject that is not a family", () => {
      const quads = parse(
        "ds:global.other ds:hasModifier ds:global.modifier.x.",
      );
      expect(listFamilies(quads)).toEqual([]);
    });
  });

  describe("listResolverModifiers", () => {
    it("lists each modifier by name with its context names, less none, in snake case", () => {
      const quads = parse(`
        dt:axis.lifecycle a w3c-tokens:ResolverModifier;
          w3c-tokens:name "lifecycle";
          w3c-tokens:context dt:context.lifecycle.none, dt:context.lifecycle.inProgress.
        dt:context.lifecycle.none w3c-tokens:name "none".
        dt:context.lifecycle.inProgress w3c-tokens:name "inProgress".
      `);
      expect(listResolverModifiers(quads)).toEqual([
        set("lifecycle", ["in_progress"]),
      ]);
    });

    it("falls back to the IRI segment when a node has no name", () => {
      const quads = parse(`
        dt:axis.colorVision a w3c-tokens:ResolverModifier;
          w3c-tokens:context dt:context.colorVision.protan.
      `);
      expect(listResolverModifiers(quads)).toEqual([
        set("color_vision", ["protan"]),
      ]);
    });

    it("lists a modifier without contexts with an empty set", () => {
      const quads = parse("dt:axis.product a w3c-tokens:ResolverModifier.");
      expect(listResolverModifiers(quads)).toEqual([set("product", [])]);
    });
  });

  describe("compareValueSets", () => {
    it("reports nothing when every shared name holds the same values", () => {
      expect(
        compareValueSets(
          [set("release", ["alpha", "beta"])],
          [set("release", ["beta", "alpha"])],
        ),
      ).toEqual([]);
    });

    it("reports the values found on one side only, sorted", () => {
      expect(
        compareValueSets(
          [set("severity", ["information", "warning", "error", "critical"])],
          [set("severity", ["warning", "success", "information", "error"])],
        ),
      ).toEqual([
        {
          name: "severity",
          onlyInResolver: ["success"],
          onlyInGraph: ["critical"],
        },
      ]);
    });

    it("skips a family without a resolver modifier and a resolver modifier without a family", () => {
      expect(
        compareValueSets(
          [set("contrast", ["more", "less"])],
          [set("breakpoint", ["small", "large"])],
        ),
      ).toEqual([]);
    });
  });
});
