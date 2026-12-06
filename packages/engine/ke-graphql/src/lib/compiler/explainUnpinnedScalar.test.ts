import { describe, expect, it } from "vitest";
import { XSD } from "../shared/index.js";
import explainUnpinnedScalar from "./explainUnpinnedScalar.js";

const NONE = { bases: new Map<string, string>(), unions: new Map() };
const x = (local: string) => `${XSD}${local}`;

describe("explainUnpinnedScalar", () => {
  // Pinned when every value of the datatype reads as the scalar with no
  // coercion that can fail — through the derivation tree, never by scalar.
  it.each<[string, string | undefined, boolean]>([
    ["String", undefined, false],
    ["String", x("string"), true],
    ["String", x("integer"), true],
    ["String", "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString", true],
    ["Boolean", x("boolean"), true],
    ["Boolean", x("string"), false],
    ["Int", x("int"), true],
    ["Int", x("short"), true],
    ["Int", x("unsignedByte"), true],
    ["Int", x("integer"), false],
    ["Int", x("long"), false],
    ["Int", x("unsignedInt"), false],
    ["Int", x("nonNegativeInteger"), false],
    ["Float", x("long"), false],
    ["Float", x("int"), true],
    ["Float", x("unsignedInt"), true],
    ["Float", x("unsignedLong"), false],
    ["Float", x("double"), false],
    ["Float", x("float"), false],
    ["Float", x("decimal"), false],
    ["Float", x("integer"), false],
    ["Float", undefined, false],
    // A scalar outside the four reads any literal, as String does.
    ["ID", undefined, false],
    ["ID", x("string"), true],
  ])("%s from %s → pinned %s", (scalar, datatype, pinned) => {
    expect(explainUnpinnedScalar(scalar, datatype, NONE) === undefined).toBe(
      pinned,
    );
  });

  it("follows a custom datatype to its base and a union to every member", () => {
    const custom = {
      bases: new Map([
        ["urn:Small", x("short")],
        ["urn:Big", x("integer")],
      ]),
      unions: new Map([
        ["urn:Both", ["urn:Small", x("byte")]],
        ["urn:Mixed", ["urn:Small", "urn:Big"]],
      ]),
    };
    expect(explainUnpinnedScalar("Int", "urn:Small", custom)).toBeUndefined();
    expect(explainUnpinnedScalar("Int", "urn:Both", custom)).toBeUndefined();
    expect(explainUnpinnedScalar("Int", "urn:Mixed", custom)).toContain(
      "xsd:int",
    );
  });

  it("says what to add for each scalar", () => {
    expect(explainUnpinnedScalar("Float", x("double"), NONE)).toContain("NaN");
    expect(explainUnpinnedScalar("Boolean", undefined, NONE)).toContain(
      "xsd:boolean",
    );
  });
});
