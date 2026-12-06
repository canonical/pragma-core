import { createStore } from "@canonical/ke";
import { compile } from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildLookupDocument } from "./buildLookupDocument.js";

/** A page whose properties carry a verb and an acronym, as compiled names. */
const PAGE_TTL = `
@prefix ex: <https://example.com/site#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:Page a owl:Class .
ex:hasURL a owl:DatatypeProperty ; rdfs:domain ex:Page ; rdfs:range xsd:string .
ex:isHTTPOnly a owl:DatatypeProperty ; rdfs:domain ex:Page ; rdfs:range xsd:boolean .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Page ; rdfs:range xsd:string .
ex:home a ex:Page ; ex:hasURL "/" ; ex:isHTTPOnly "true" ; ex:title "Home" .
`;

let schema: GraphQLSchema;
let dispose: () => void;
beforeAll(async () => {
  const store = await createStore({ sources: [{ content: PAGE_TTL }] });
  dispose = () => store.dispose();
  schema = (await compile(store)).schema;
});
afterAll(() => dispose());

describe("buildLookupDocument", () => {
  it("selects the field the compiler named from an acronym property", () => {
    const plan = buildLookupDocument(
      {
        source: "graphql",
        by: "ex:title",
        graphqlType: "Page",
        fields: [
          { name: "url", property: "https://example.com/site#hasURL" },
          { name: "httpOnly", property: "https://example.com/site#isHTTPOnly" },
          { name: "title", property: "https://example.com/site#title" },
        ],
      },
      schema,
      "t",
    );
    expect(plan.source).toMatch(
      /\.\.\. on Page \{\s*url\s+httpOnly\s+title\s*\}/,
    );
  });
});
