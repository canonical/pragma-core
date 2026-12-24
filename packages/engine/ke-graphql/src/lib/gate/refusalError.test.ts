import { buildSchema, GraphQLSchema, parse } from "graphql";
import { describe, expect, it } from "vitest";
import {
  readsStoreData,
  refusalError,
  STORE_NOT_CONFORMING,
} from "./refusalError.js";
import type { StoreRefusal } from "./storeRefusal.js";

const SDL = `
  type Query {
    validation: String
    ontologies: [String]
    ontologyClass: OntologyClass
    products: [Product]
  }
  type OntologyClass {
    uri: String
    instanceCount: Int
    instances: [Product]
  }
  type Product {
    name: String
  }
`;

/** The test schema, with the gate marker the compiler would record or none. */
const schemaWith = (exposeReport?: boolean): GraphQLSchema =>
  new GraphQLSchema({
    ...buildSchema(SDL).toConfig(),
    extensions:
      exposeReport === undefined ? {} : { keGraphql: { exposeReport } },
  });

const REFUSAL: StoreRefusal = {
  reason: "violations",
  message: "The store does not conform to its shapes: 1 violation.",
  violations: 1,
  details: { first: { focus: "http://example.org/a" } },
};

describe("readsStoreData", () => {
  const schema = schemaWith();

  it("is false for the report, introspection and the ontology roots", () => {
    for (const query of [
      "{ validation }",
      "{ __typename }",
      "{ __schema { queryType { name } } }",
      '{ __type(name: "Product") { name } }',
      "{ ontologies ontologyClass { uri instanceCount } }",
    ]) {
      expect(readsStoreData(schema, parse(query)), query).toBe(false);
    }
  });

  it("is true for any other root field, alone or beside an ungated one", () => {
    expect(readsStoreData(schema, parse("{ products { name } }"))).toBe(true);
    expect(
      readsStoreData(schema, parse("{ validation products { name } }")),
    ).toBe(true);
  });

  it("is true for a class's instances below an ungated root", () => {
    expect(
      readsStoreData(schema, parse("{ ontologyClass { instances { name } } }")),
    ).toBe(true);
  });

  it("counts a fragment no operation uses and a selection that is skipped", () => {
    expect(
      readsStoreData(
        schema,
        parse("{ validation } fragment Unused on Query { products { name } }"),
      ),
    ).toBe(true);
    expect(
      readsStoreData(
        schema,
        parse("{ validation products @skip(if: true) { name } }"),
      ),
    ).toBe(true);
  });
});

describe("refusalError", () => {
  it("answers with the code, the reason and the count, in a message that names no data", () => {
    const error = refusalError(REFUSAL);

    expect(error.message).toBe(
      "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
    );
    expect(error.extensions).toEqual({
      code: STORE_NOT_CONFORMING,
      reason: "violations",
      violations: 1,
    });
  });

  it("says a failed run could not validate", () => {
    const error = refusalError({
      reason: "failed",
      message: "The store could not validate its data: a recursive shape",
      violations: 0,
      details: { error: "a recursive shape" },
    });

    expect(error.message).toBe(
      "The store could not validate its data, so this schema does not serve it; query `validation` for the report.",
    );
    expect(error.extensions).toMatchObject({ reason: "failed", violations: 0 });
  });

  it("adds the details only for a schema that shows the report", () => {
    expect(refusalError(REFUSAL, schemaWith(true)).extensions).toMatchObject({
      first: { focus: "http://example.org/a" },
    });
    expect(
      refusalError(REFUSAL, schemaWith(false)).extensions,
    ).not.toHaveProperty("first");
    expect(refusalError(REFUSAL, schemaWith()).extensions).not.toHaveProperty(
      "first",
    );
  });
});
