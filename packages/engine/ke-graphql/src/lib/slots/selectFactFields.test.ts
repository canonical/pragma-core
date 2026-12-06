import { describe, expect, it } from "vitest";
import type { MappedField } from "../shared/index.js";
import { selectFactFields, toLexicals } from "./selectFactFields.js";

const NS = "http://example.org/";
const uri = (local: string) => `${NS}${local}`;

const field = (name: string, over: Partial<MappedField> = {}): MappedField => ({
  owlUri: uri(name),
  graphqlName: name,
  type: { kind: "scalar", name: "String" },
  nullable: true,
  list: false,
  resolverTemplate: "datatype",
  propertyUri: uri(name),
  shaclRequired: false,
  nonNull: false,
  ...over,
});

describe("selectFactFields", () => {
  it("keeps single-valued scalar fields, ordered by field name", () => {
    expect(
      selectFactFields([
        field("version"),
        field("tags", { list: true }),
        field("owner", { type: { kind: "type", name: "Person" } }),
        field("Tier"),
        field("count", { type: { kind: "scalar", name: "Int" } }),
      ]),
    ).toEqual([
      { predicate: uri("Tier"), name: "Tier" },
      { predicate: uri("count"), name: "count" },
      { predicate: uri("version"), name: "version" },
    ]);
  });
});

describe("toLexicals", () => {
  it("keeps the literals, normalizing an absent tag to the empty one", () => {
    expect(
      toLexicals([
        { kind: "literal", value: "Gare", language: "fr" },
        { kind: "literal", value: "Station" },
        { kind: "uri", value: uri("x") },
      ]),
    ).toEqual([
      { value: "Gare", lang: "fr" },
      { value: "Station", lang: "" },
    ]);
  });
});
