// =============================================================================
// Promotion: on a store created with `validation: "enforce"`, a required
// field is non-null exactly when decidePromotion says so, and a required
// field that stays nullable says why (M007). Each case changes one clause.
// =============================================================================

import {
  createStore,
  DEFINITIONS_GRAPH,
  type ValidationMode,
} from "@canonical/ke";
import { type GraphQLObjectType, isInterfaceType } from "graphql";
import { describe, expect, it } from "vitest";
import { type CompilerResult, compile } from "../../lib/compiler/index.js";

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .

ex:Doc a owl:Class .
ex:Ref a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:integer .
ex:ratio a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:decimal .
ex:flag a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:boolean .
ex:label a owl:DatatypeProperty ; rdfs:domain ex:Doc .
ex:owner a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Ref .
ex:tags a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string ; graphql:singular false .
`;

/** Compile a graph from a store under a validation mode. */
const compiled = async (
  ttl: string,
  validation: ValidationMode = "enforce",
): Promise<CompilerResult> => {
  const store = await createStore({
    sources: [{ graph: DEFINITIONS_GRAPH, content: `${HEAD}\n${ttl}` }],
    validation,
  });
  try {
    return await compile(store);
  } finally {
    store.dispose();
  }
};

/** The printed type of `Type.field`. */
const typeOf = (result: CompilerResult, type: string, field: string) =>
  String(
    (result.schema.getType(type) as GraphQLObjectType).getFields()[field]?.type,
  );

/** The M007 messages for `Type.field`. */
const whyNot = (result: CompilerResult, type: string, field: string) =>
  result.diagnostics
    .filter(
      (d) => d.code === "M007" && d.message.startsWith(`${type}.${field} `),
    )
    .map((d) => d.message);

/** A node shape on ex:Doc with the given property shapes. */
const docShape = (...properties: string[]) =>
  `ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;\n${properties
    .map((p) => `  sh:property [ ${p} ]`)
    .join(" ;\n")} .`;

describe("promotion on a store that enforces its shapes", () => {
  it("makes a plain, pinned requirement non-null, and only under enforce", async () => {
    const shapes = docShape(
      "sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string",
    );
    const enforced = await compiled(shapes);
    expect(typeOf(enforced, "Doc", "title")).toBe("String!");
    expect(enforced.sdl).toContain("# validated-store: true");
    expect(enforced.sdl).toContain("# shacl-profile: shacl-1.2");
    expect(enforced.schema.extensions).toMatchObject({
      keGraphql: { validatedStore: true },
    });
    const reported = await compiled(shapes, "report");
    expect(typeOf(reported, "Doc", "title")).toBe("String");
    expect(reported.sdl).toContain("# validated-store: false");
    expect(whyNot(reported, "Doc", "title")).toEqual([]);
  });

  it.each([
    ["a warning", "sh:severity sh:Warning"],
    ["a deactivated shape", "sh:deactivated true"],
  ])("reads no requirement from %s", async (_, extra) => {
    const result = await compiled(
      docShape(
        `sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ; ${extra}`,
      ),
    );
    expect(typeOf(result, "Doc", "title")).toBe("String");
    expect(whyNot(result, "Doc", "title")).toEqual([]);
  });

  it("reads no requirement from a conditional node shape or a node target", async () => {
    const result = await compiled(`
      ex:Cond a sh:NodeShape ; sh:property [ sh:path ex:flag ; sh:hasValue true ] .
      ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ; sh:condition ex:Cond ;
        sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] .
      ex:One a sh:NodeShape ; sh:targetNode ex:d1 ;
        sh:property [ sh:path ex:label ; sh:minCount 1 ; sh:datatype xsd:string ] .
      ex:Inv a sh:NodeShape ; sh:targetClass ex:Ref ;
        sh:property [ sh:path [ sh:inversePath ex:owner ] ; sh:minCount 1 ] .`);
    expect(typeOf(result, "Doc", "title")).toBe("String");
    expect(typeOf(result, "Doc", "label")).toBe("String");
  });

  it("keeps a requirement that only sh:or branches state nullable, and says so", async () => {
    const result = await compiled(`
      ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ; sh:or (
        [ sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] ]
        [ sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ; sh:maxCount 1 ] ]
      ) .`);
    expect(typeOf(result, "Doc", "title")).toBe("String");
    expect(whyNot(result, "Doc", "title")[0]).toContain("sh:or branches");
  });

  it.each([
    ["sh:defaultValue", 'sh:defaultValue "untitled"'],
    ["sh:values", 'sh:values "untitled"'],
  ])("keeps a requirement %s satisfies nullable", async (_, extra) => {
    const result = await compiled(
      docShape(
        `sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ; ${extra}`,
      ),
    );
    expect(typeOf(result, "Doc", "title")).toBe("String");
    expect(whyNot(result, "Doc", "title")[0]).toContain(
      "sh:defaultValue or sh:values",
    );
  });

  it("checks that a default really satisfies the minimum with no value", async () => {
    const store = await createStore({
      sources: [
        {
          graph: DEFINITIONS_GRAPH,
          content: `${HEAD}\nex:d1 a ex:Doc .\n${docShape(
            'sh:path ex:title ; sh:minCount 1 ; sh:defaultValue "untitled"',
          )}`,
        },
      ],
      validation: "enforce",
    });
    expect(store.validation?.results).toEqual([]);
    store.dispose();
  });

  it("promotes a defaulted shape's requirement when another plain shape states it too", async () => {
    const result = await compiled(
      docShape(
        'sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ; sh:defaultValue "x"',
        "sh:path ex:title ; sh:minCount 1",
      ),
    );
    expect(typeOf(result, "Doc", "title")).toBe("String!");
  });

  it.each<[string, string, string, string | undefined]>([
    ["title", "", "String", "add sh:datatype"],
    ["title", "sh:datatype xsd:token", "String!", undefined],
    ["label", "sh:datatype xsd:string", "String!", undefined],
    ["count", "sh:datatype xsd:integer", "Int", "GraphQL Int holds 32 bits"],
    ["count", "sh:datatype xsd:int", "Int!", undefined],
    ["ratio", "sh:datatype xsd:decimal", "Float", "NaN and INF"],
    ["ratio", "sh:datatype xsd:long", "Float", "2^53"],
    ["ratio", "sh:datatype xsd:int", "Float!", undefined],
    ["flag", "sh:datatype xsd:boolean", "Boolean!", undefined],
    [
      "title",
      "sh:datatype ( xsd:string xsd:token )",
      "String",
      "add sh:datatype",
    ],
  ])("decides %s with %s as %s", async (field, extra, type, reason) => {
    const result = await compiled(
      docShape(`sh:path ex:${field} ; sh:minCount 1 ; ${extra}`),
    );
    expect(typeOf(result, "Doc", field)).toBe(type);
    const why = whyNot(result, "Doc", field);
    expect(why[0]).toEqual(
      reason ? expect.stringContaining(reason) : undefined,
    );
  });

  it("promotes a value-per-language field, whose resolver falls back to any language", async () => {
    const result = await compiled(
      docShape(
        "sh:path ex:label ; sh:minCount 1 ; sh:datatype rdf:langString ; sh:uniqueLang true",
      ),
    );
    expect(result.sdl).toContain('label(lang: String = "en"): String!');
  });

  it("leaves a list as [T!]! with no diagnostic", async () => {
    const result = await compiled(
      docShape("sh:path ex:tags ; sh:minCount 1 ; sh:datatype xsd:string"),
    );
    expect(typeOf(result, "Doc", "tags")).toBe("[String!]!");
    expect(whyNot(result, "Doc", "tags")).toEqual([]);
  });

  describe("object fields", () => {
    it("promotes with sh:class and sh:nodeKind sh:IRI", async () => {
      const result = await compiled(
        docShape(
          "sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:class ex:Ref ; sh:nodeKind sh:IRI",
        ),
      );
      expect(typeOf(result, "Doc", "owner")).toBe("Ref!");
    });

    it.each([
      ["no node kind", "sh:class ex:Ref", "sh:nodeKind sh:IRI"],
      ["no class", "sh:nodeKind sh:IRI", "add sh:class Ref"],
      [
        "an undeclared class",
        "sh:class ex:Nowhere ; sh:nodeKind sh:IRI",
        "add sh:class Ref",
      ],
      [
        "a list of classes",
        "sh:class ( ex:Ref ex:Doc ) ; sh:nodeKind sh:IRI",
        "add sh:class Ref",
      ],
    ])("stays nullable with %s", async (_, extra, reason) => {
      const result = await compiled(
        docShape(`sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; ${extra}`),
      );
      expect(typeOf(result, "Doc", "owner")).toBe("Ref");
      expect(whyNot(result, "Doc", "owner")[0]).toContain(reason);
      // The line to write, whole.
      expect(whyNot(result, "Doc", "owner")[0]).toContain(
        "sh:property [ sh:path <http://example.org/owner> ; sh:minCount 1 ; sh:class <http://example.org/Ref> ; sh:nodeKind sh:IRI ]",
      );
    });

    it("stays nullable when a class under the range is abstract or undeclared", async () => {
      const shape = docShape(
        "sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:class ex:Ref ; sh:nodeKind sh:IRI",
      );
      const abstract = await compiled(`${shape}
        ex:SubRef a owl:Class ; rdfs:subClassOf ex:Ref ; graphql:abstract true .
        ex:Leaf a owl:Class ; rdfs:subClassOf ex:SubRef .`);
      expect(typeOf(abstract, "Doc", "owner")).toBe("Ref");
      expect(whyNot(abstract, "Doc", "owner")[0]).toContain(
        "SubRef is abstract",
      );
      const undeclared = await compiled(`${shape}
        ex:Stray rdfs:subClassOf ex:Ref .
        ex:Strayer rdfs:subClassOf ex:Stray .`);
      expect(whyNot(undeclared, "Doc", "owner")[0]).toContain(
        "Stray is a subclass of Ref that is not declared",
      );
      const blank = await compiled(`${shape}
        [] rdfs:subClassOf ex:Ref .`);
      expect(whyNot(blank, "Doc", "owner")[0]).toContain("a blank node");
    });

    it("stays nullable when the range is abstract, and when a class is not projected", async () => {
      const abstract = await compiled(`
        ex:Ref graphql:abstract true .
        ex:RefA a owl:Class ; rdfs:subClassOf ex:Ref .
        ${docShape(
          "sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:class ex:Ref ; sh:nodeKind sh:IRI",
        )}`);
      // Under enforce a class is abstract only when declared so.
      expect(isInterfaceType(abstract.schema.getType("Ref"))).toBe(true);
      expect(whyNot(abstract, "Doc", "owner")[0]).toContain("Ref is abstract");
      const hidden = await (async () => {
        const store = await createStore({
          sources: [
            {
              graph: DEFINITIONS_GRAPH,
              content: `${HEAD}
                ex:Doc graphql:expose true .
                ex:Ref graphql:expose true ; graphql:abstract false .
                ex:Hidden a owl:Class ; rdfs:subClassOf ex:Ref .
                ${docShape(
                  "sh:path ex:owner ; sh:minCount 1 ; sh:maxCount 1 ; sh:class ex:Ref ; sh:nodeKind sh:IRI",
                )}`,
            },
          ],
          validation: "enforce",
        });
        const result = await compile(store, { mode: "explicit" });
        store.dispose();
        return result;
      })();
      expect(whyNot(hidden, "Doc", "owner")[0]).toContain(
        "Hidden is not projected",
      );
    });

    it("keeps a union-typed field nullable", async () => {
      const result = await compiled(`
        ex:Other a owl:Class .
        ex:either a owl:ObjectProperty ; rdfs:domain ex:Doc ;
          rdfs:range [ owl:unionOf ( ex:Ref ex:Other ) ] ; graphql:singular true .
        ${docShape(
          "sh:path ex:either ; sh:minCount 1 ; sh:class ex:Ref ; sh:nodeKind sh:IRI",
        )}`);
      expect(whyNot(result, "Doc", "either")[0]).toContain("union-typed");
    });
  });

  describe("embedded values", () => {
    const EMBED = `
      ex:Part a owl:Class ; graphql:embeddable true .
      ex:Abstract a owl:Class ; graphql:embeddable true ; graphql:abstract true .
      ex:part a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Part ; graphql:singular true .
      ex:shape a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Abstract ; graphql:singular true .
      ex:size a owl:DatatypeProperty ; rdfs:domain ex:Part ; rdfs:range xsd:string .
      ex:PartShape a sh:NodeShape ; sh:targetClass ex:Part ;
        sh:property [ sh:path ex:size ; sh:minCount 1 ; sh:datatype xsd:string ] .`;

    it("promotes an embedded field with sh:nodeKind sh:BlankNode, never the fields of the embedded type", async () => {
      const result = await compiled(`${EMBED}
        ${docShape("sh:path ex:part ; sh:minCount 1 ; sh:nodeKind sh:BlankNode")}`);
      expect(typeOf(result, "Doc", "part")).toBe("Part!");
      expect(typeOf(result, "Part", "size")).toBe("String");
      expect(whyNot(result, "Part", "size")[0]).toContain("embedded value");
    });

    it("keeps an embedded field nullable without the node kind or with an abstract range", async () => {
      const result = await compiled(`${EMBED}
        ${docShape(
          "sh:path ex:part ; sh:minCount 1",
          "sh:path ex:shape ; sh:minCount 1 ; sh:nodeKind sh:BlankNode",
        )}`);
      expect(whyNot(result, "Doc", "part")[0]).toContain("sh:BlankNode");
    });
  });

  describe("classes and interfaces", () => {
    const TREE = `
      ex:Base a owl:Class ; graphql:abstract true .
      ex:Left a owl:Class ; rdfs:subClassOf ex:Base .
      ex:Right a owl:Class ; rdfs:subClassOf ex:Base .
      ex:name a owl:DatatypeProperty ; rdfs:domain ex:Base ; rdfs:range xsd:string .`;

    it("promotes on an interface and every implementor from a shape on the superclass", async () => {
      const result = await compiled(`${TREE}
        ex:BaseShape a sh:NodeShape ; sh:targetClass ex:Base ;
          sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string ] .`);
      expect(typeOf(result, "Base", "name")).toBe("String!");
      expect(typeOf(result, "Left", "name")).toBe("String!");
      expect(typeOf(result, "Right", "name")).toBe("String!");
    });

    it("promotes on one implementor only, and keeps the interface nullable", async () => {
      const result = await compiled(`${TREE}
        ex:LeftShape a sh:NodeShape ; sh:targetClass ex:Left ;
          sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:datatype xsd:string ] .`);
      expect(typeOf(result, "Left", "name")).toBe("String!");
      expect(typeOf(result, "Right", "name")).toBe("String");
      expect(typeOf(result, "Base", "name")).toBe("String");
    });

    it("demotes an interface field an implementor keeps nullable", async () => {
      // Base pins the value to xsd:int; Right's own shape names the weaker
      // xsd:integer, which is the datatype Right reads first, so Right keeps
      // the field nullable and the interface cannot promise more than it.
      const result = await compiled(`${TREE}
        ex:size a owl:DatatypeProperty ; rdfs:domain ex:Base ; rdfs:range xsd:integer .
        ex:BaseShape a sh:NodeShape ; sh:targetClass ex:Base ;
          sh:property [ sh:path ex:size ; sh:minCount 1 ; sh:datatype xsd:int ] .
        ex:RightShape a sh:NodeShape ; sh:targetClass ex:Right ;
          sh:property [ sh:path ex:size ; sh:datatype xsd:integer ] .`);
      expect(typeOf(result, "Left", "size")).toBe("Int!");
      expect(typeOf(result, "Right", "size")).toBe("Int");
      expect(typeOf(result, "Base", "size")).toBe("Int");
      expect(whyNot(result, "Base", "size")[0]).toContain(
        "Right, which implements it, keeps it nullable",
      );
    });

    it("promotes from a shape that is itself the class (an implicit target)", async () => {
      const result = await compiled(`
        ex:Doc a rdfs:Class, sh:NodeShape ;
          sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] .`);
      expect(typeOf(result, "Doc", "title")).toBe("String!");
    });
  });

  describe("a schema that reads nothing from the data", () => {
    const DEFINITIONS = `
      ex:Part a owl:Class .
      ex:Sub a owl:Class ; rdfs:subClassOf ex:Ref .
      ex:part a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Part .
      ${docShape("sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string")}`;
    const DATA = `
      ex:d1 a ex:Doc ; ex:title "One" ; ex:part [ a ex:Part ] .
      ex:r1 a ex:Ref .`;

    it("prints the same SDL from definitions alone as from definitions and data", async () => {
      const empty = await compiled(DEFINITIONS);
      const full = await compiled(`${DEFINITIONS}\n${DATA}`);
      expect(full.sdl.length).toBeGreaterThan(0);
      expect(full.sdl).toBe(empty.sdl);
      // Under report, the data decides abstract and embeddable.
      const reported = await compiled(`${DEFINITIONS}\n${DATA}`, "report");
      expect(reported.sdl).not.toBe(
        (await compiled(DEFINITIONS, "report")).sdl,
      );
    });
  });
});
