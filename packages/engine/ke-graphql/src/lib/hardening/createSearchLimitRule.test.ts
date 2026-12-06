import { buildSchema, parse, validate } from "graphql";
import { describe, expect, it } from "vitest";
import createSearchLimitRule from "./createSearchLimitRule.js";

const schema = buildSchema(`
  type Query { search(text: String!): [String!]! node: String }
  type Mutation { search(text: String!): String }
`);

const searchErrors = (query: string, maxSearches = 1) =>
  validate(schema, parse(query), [createSearchLimitRule(maxSearches)]);

describe("createSearchLimitRule", () => {
  it("passes an operation within the limit", () => {
    expect(searchErrors(`{ search(text: "a") node }`)).toHaveLength(0);
  });

  it("rejects aliased searches beyond the limit", () => {
    const errors = searchErrors(
      `{ a: search(text: "a") b: search(text: "b") }`,
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe(
      "Query selects search 2 times; at most 1 allowed",
    );
  });

  it("allows as many as the limit states", () => {
    expect(
      searchErrors(`{ a: search(text: "a") b: search(text: "b") }`, 2),
    ).toHaveLength(0);
  });

  it("counts through inline fragments and named fragment spreads", () => {
    expect(
      searchErrors(
        `{ ... on Query { a: search(text: "a") } ...F } fragment F on Query { b: search(text: "b") }`,
      ),
    ).toHaveLength(1);
  });

  it("counts a fragment once per spread", () => {
    expect(
      searchErrors(
        `{ a: node ...F x: node ...F } fragment F on Query { search(text: "b") }`,
      ),
    ).toHaveLength(1);
  });

  it("guards fragment cycles and ignores an undefined fragment", () => {
    const query = `{ ...F ...Missing } fragment F on Query { search(text: "a") ...F }`;
    expect(searchErrors(query)).toHaveLength(0);
  });

  it("ignores operations other than queries", () => {
    expect(
      searchErrors(`mutation { a: search(text: "a") b: search(text: "b") }`),
    ).toHaveLength(0);
  });
});
