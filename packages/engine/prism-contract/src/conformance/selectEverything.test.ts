import { buildSchema } from "graphql";
import { describe, expect, it } from "vitest";
import selectEverything from "./selectEverything.js";

const schema = buildSchema(`
  type Query { thing(id: ID!): Thing things(first: Int): [Thing!]! }
  type Thing { name: String! parent: Thing }
`);

describe("selectEverything", () => {
  it("selects every field once per path, with the required arguments given", () => {
    const { query, coordinates } = selectEverything(schema, {
      "Query.thing": '(id: "t")',
    });
    expect(query).toBe(
      '{ thing(id: "t") { name parent { __typename } } things { name parent { __typename } } }',
    );
    expect([...coordinates].sort()).toEqual([
      "Query.thing",
      "Query.things",
      "Thing.name",
      "Thing.parent",
    ]);
  });
});
