import { describe, expect, it } from "vitest";
import type { ShaclPath, ValidationResult } from "../types.js";
import describeValidationResult from "./describeValidationResult.js";

const EX = "http://example.org/";
const SH = "http://www.w3.org/ns/shacl#";
const prefixes = { ex: EX, exx: `${EX}x/` };

const result = (fields: Partial<ValidationResult> = {}): ValidationResult => ({
  focus: { termType: "NamedNode", value: `${EX}button` },
  path: { kind: "predicate", iri: `${EX}tier` },
  component: `${SH}MinCountConstraintComponent`,
  severity: `${SH}Violation`,
  sourceShape: { termType: "BlankNode", value: "b0" },
  sourceShapeId: "_:b0",
  messages: [],
  ...fields,
});

describe("describeValidationResult", () => {
  it("names the thing and the property in a sentence for the component", () => {
    expect(describeValidationResult(result(), { prefixes })).toEqual({
      thing: "ex:button",
      property: "ex:tier",
      message: "ex:button has too few values for ex:tier.",
    });
  });

  it("prefers the shape's message in the language asked for, else untagged, else the first", () => {
    const messages = [
      { termType: "Literal", value: "Il faut un niveau.", language: "fr" },
      { termType: "Literal", value: "A block needs a tier." },
      {
        termType: "Literal",
        value: "Ein Block braucht eine Stufe.",
        language: "de",
      },
    ] as ValidationResult["messages"];
    expect(describeValidationResult(result({ messages })).message).toBe(
      "A block needs a tier.",
    );
    expect(
      describeValidationResult(result({ messages }), { lang: "de" }).message,
    ).toBe("Ein Block braucht eine Stufe.");
    expect(
      describeValidationResult(result({ messages: [messages[0] as never] }))
        .message,
    ).toBe("Il faut un niveau.");
  });

  it("uses the longest namespace, and brackets an IRI no prefix covers", () => {
    const described = describeValidationResult(
      result({
        focus: { termType: "NamedNode", value: `${EX}x/deep` },
        path: { kind: "predicate", iri: "http://other.org/p" },
        component: `${SH}ClassConstraintComponent`,
        value: { termType: "Literal", value: "v" },
      }),
      { prefixes },
    );
    expect(described).toEqual({
      thing: "exx:deep",
      property: "<http://other.org/p>",
      message:
        'exx:deep has a value for <http://other.org/p> that is not of the required class: "v".',
    });
    expect(
      describeValidationResult(
        result({ focus: { termType: "NamedNode", value: EX } }),
        { prefixes },
      ).thing,
    ).toBe(`<${EX}>`);
  });

  it("writes complex paths in SPARQL syntax", () => {
    const p: ShaclPath = { kind: "predicate", iri: `${EX}p` };
    const q: ShaclPath = { kind: "predicate", iri: `${EX}q` };
    const paths: Array<[ShaclPath, string]> = [
      [{ kind: "inverse", path: p }, "^ex:p"],
      [{ kind: "sequence", paths: [p, q] }, "(ex:p/ex:q)"],
      [{ kind: "alternative", paths: [p, q] }, "(ex:p|ex:q)"],
      [{ kind: "zeroOrMore", path: p }, "ex:p*"],
      [{ kind: "oneOrMore", path: p }, "ex:p+"],
      [{ kind: "zeroOrOne", path: p }, "ex:p?"],
    ];
    for (const [path, expected] of paths) {
      expect(
        describeValidationResult(result({ path }), { prefixes }).property,
      ).toBe(expected);
    }
  });

  it("words every core component it knows, and falls back on the component's name", () => {
    const components = [
      "MaxCount",
      "Datatype",
      "NodeKind",
      "Pattern",
      "MinLength",
      "MaxLength",
      "In",
      "HasValue",
      "UniqueLang",
      "Closed",
    ];
    for (const name of components) {
      const { message } = describeValidationResult(
        result({
          component: `${SH}${name}ConstraintComponent`,
          value: { termType: "BlankNode", value: "b1" },
        }),
        { prefixes },
      );
      expect(message).toContain("ex:button");
      expect(message).toContain("ex:tier");
    }
    expect(
      describeValidationResult(
        result({ component: `${SH}NodeConstraintComponent`, path: undefined }),
      ).message,
    ).toBe(`<${EX}button> fails Node.`);
    const custom = describeValidationResult(
      result({
        component: `${EX}Custom`,
        focus: { termType: "BlankNode", value: "b2" },
      }),
      { prefixes },
    );
    expect(custom).toEqual({
      thing: "a blank node",
      property: "ex:tier",
      message: `a blank node fails ${EX}Custom on ex:tier.`,
    });
    expect(
      describeValidationResult(
        result({
          component: `${SH}MinCountConstraintComponent`,
          path: undefined,
        }),
      ).message,
    ).toBe(`<${EX}button> has too few values for the node itself.`);
  });
});
