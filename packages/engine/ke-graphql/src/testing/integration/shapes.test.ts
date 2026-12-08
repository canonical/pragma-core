// =============================================================================
// What the shapes say, read into the schema: types, descriptions and the
// class-scoped field metadata, through the knowledge engine's description.
// =============================================================================

import { createStore, type Store } from "@canonical/ke";
import { graphql, printSchema } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import {
  CompilationError,
  type CompilerResult,
  compile,
  type SchemaPluginOptions,
} from "../../lib/compiler/index.js";
import { getLocalName } from "../../lib/shared/index.js";
import { PREFIXES } from "../index.js";

const HEAD = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
`;

let stores: Store[] = [];
afterEach(() => {
  for (const store of stores) store.dispose();
  stores = [];
});

const boot = async (ttl: string): Promise<Store> => {
  const store = await createStore({
    sources: [{ content: `${HEAD}${ttl}` }],
    prefixes: PREFIXES,
  });
  stores.push(store);
  return store;
};

const setup = async (
  ttl: string,
  options: SchemaPluginOptions = {},
): Promise<{ result: CompilerResult; store: Store }> => {
  const store = await boot(ttl);
  return { result: await compile(store, options), store };
};

const run = async (
  compiled: { result: CompilerResult; store: Store },
  source: string,
) => {
  const response = await graphql({
    schema: compiled.result.schema,
    source,
    contextValue: compiled.result.createContext(compiled.store),
  });
  expect(response.errors).toBeUndefined();
  return response.data as Record<string, never>;
};

const PERSON = `
ex:Person a owl:Class .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Person ; rdfs:range xsd:string ;
  rdfs:label "name" ; rdfs:comment "What the person is called." .
ex:age a owl:DatatypeProperty ; rdfs:domain ex:Person .
ex:nick a owl:DatatypeProperty ; rdfs:domain ex:Person ; rdfs:range xsd:string .
ex:tags a owl:DatatypeProperty ; rdfs:domain ex:Person ; rdfs:range xsd:string .
ex:motto a owl:DatatypeProperty ; rdfs:domain ex:Person .
ex:ada a ex:Person ; ex:name "Ada" ; ex:age 36 ; ex:tags "a", "b" ;
  ex:motto "Analyse"@en, "Analyser"@fr .
`;

const PERSON_SHAPE = `
ex:identity a sh:PropertyGroup ; rdfs:label "Identity"@en, "Identité"@fr ; sh:order 1 .
ex:details a sh:PropertyGroup ; sh:order 2 .
ex:PersonShape a sh:NodeShape ; sh:targetClass ex:Person ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:string ;
    sh:name "Full name"@en, "Nom"@fr ; sh:description "How the person is addressed." ;
    sh:group ex:identity ; sh:order 1 ; sh:pattern "^[A-Z]" ; sh:minLength 2 ; sh:maxLength 40 ] ;
  sh:property [ sh:path ex:age ; sh:maxCount 1 ; sh:datatype xsd:integer ;
    sh:group ex:details ; sh:order 1 ; sh:defaultValue 0 ] ;
  sh:property [ sh:path ex:nick ; sh:maxCount 1 ; sh:in ( "x" "y" ) ; sh:minLength 1 ; sh:maxLength 1 ;
    sh:group ex:identity ; sh:order 2 ] ;
  sh:property [ sh:path ex:tags ; sh:minCount 2 ; sh:maxCount 3 ; sh:group ex:misc ] ;
  sh:property [ sh:path ex:motto ; sh:maxCount 1 ; sh:datatype rdf:langString ; sh:uniqueLang true ] .
`;

describe("shapes read into the schema", () => {
  it("serves each field's hints, limits and group on ClassProperty, in group order", async () => {
    const compiled = await setup(`${PERSON}${PERSON_SHAPE}`);
    const data = await run(
      compiled,
      `{ person(uri: "ex:ada") { _meta { fields {
          name required singular label fr: label(lang: "fr") description order
          group { uri label fr: label(lang: "fr") order } defaultValue
          minCount maxCount pattern minLength maxLength oneOf } } } }`,
    );
    const fields = (
      data.person as { _meta: { fields: Array<Record<string, unknown>> } }
    )._meta.fields;
    // Grouped fields by group order, then sh:order; the others after them.
    expect(fields.slice(0, 3).map((f) => f.name)).toEqual([
      "name",
      "nick",
      "age",
    ]);
    expect(
      fields
        .slice(3)
        .map((f) => f.name)
        .sort(),
    ).toEqual(["motto", "tags"]);
    const byName = Object.fromEntries(fields.map((f) => [f.name, f]));
    expect(fields[0]).toEqual({
      name: "name",
      required: true,
      singular: true,
      label: "Full name",
      fr: "Nom",
      description: "How the person is addressed.",
      order: 1,
      group: {
        uri: "http://example.org/identity",
        label: "Identity",
        fr: "Identité",
        order: 1,
      },
      defaultValue: null,
      minCount: 1,
      maxCount: 1,
      pattern: "^[A-Z]",
      minLength: 2,
      maxLength: 40,
      oneOf: null,
    });
    expect(fields[1]).toMatchObject({
      oneOf: ["x", "y"],
      label: "nick",
      required: false,
    });
    expect(fields[2]).toMatchObject({
      defaultValue: "0",
      group: { uri: "http://example.org/details", label: "details", order: 2 },
    });
    expect(byName.tags).toMatchObject({
      minCount: 2,
      maxCount: 3,
      singular: false,
      group: { uri: "http://example.org/misc", label: "misc", order: null },
    });
    expect(byName.motto).toMatchObject({ description: null, order: null });
  });

  it("types fields and words their descriptions from the shapes", async () => {
    const compiled = await setup(`${PERSON}${PERSON_SHAPE}`);
    const sdl = printSchema(compiled.result.schema);
    expect(sdl).toContain(
      '  """\n  How the person is addressed.\n  \n  Pattern: ^[A-Z]. At least 2 characters. At most 40 characters.\n  """\n  name: String',
    );
    expect(sdl).toContain(
      '  """One of: x, y. At least 1 character. At most 1 character."""\n  nick: String',
    );
    expect(sdl).toContain(
      '  """At least 2 values. At most 3 values."""\n  tags: [String!]!',
    );
    // sh:datatype chooses the scalar where the ontology states no range.
    expect(sdl).toContain("  age: Int\n");
    expect(sdl).toContain('  motto(lang: String = "en"): String\n');
    const data = await run(
      compiled,
      `{ person(uri: "ex:ada") { age motto fr: motto(lang: "fr") de: motto(lang: "de") nullLang: motto(lang: null) } }`,
    );
    expect(data.person).toEqual({
      age: 36,
      motto: "Analyse",
      fr: "Analyser",
      // No German value: the untagged one, else the least by (tag, value).
      de: "Analyse",
      nullLang: "Analyse",
    });
  });

  it("applies every shape on a class and its ancestors together", async () => {
    const compiled = await setup(`
ex:Block a owl:Class . ex:Component a owl:Class ; rdfs:subClassOf ex:Block .
ex:tier a owl:DatatypeProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:b0 a ex:Block . ex:b1 a ex:Component ; ex:tier "global" .
ex:BlockShape sh:targetClass ex:Block ; sh:property [ sh:path ex:tier ; sh:minCount 1 ] .
ex:ComponentShape sh:targetClass ex:Component ; sh:property [ sh:path ex:tier ; sh:maxCount 1 ] .`);
    const data = await run(
      compiled,
      `{ component(uri: "ex:b1") { tier _meta { field(name: "tier") { required singular minCount maxCount } } } }`,
    );
    expect(data.component).toEqual({
      tier: "global",
      _meta: {
        field: { required: true, singular: true, minCount: 1, maxCount: 1 },
      },
    });
  });

  it("decides nothing from a deactivated, conditional or warning shape", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:a a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:b a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:c a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:t a ex:Thing .
ex:Off sh:targetClass ex:Thing ; sh:deactivated true ; sh:property [ sh:path ex:a ; sh:minCount 1 ] .
ex:When sh:targetClass ex:Thing ; sh:condition ex:Never ; sh:property [ sh:path ex:b ; sh:minCount 1 ] .
ex:Never sh:property [ sh:path ex:flag ; sh:minCount 1 ] .
ex:Warn sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:c ; sh:minCount 1 ; sh:severity sh:Warning ; sh:name "Cee" ] .`);
    const data = await run(
      compiled,
      `{ thing(uri: "ex:t") { _meta { fields { name required label } } } }`,
    );
    const fields = (
      data.thing as { _meta: { fields: Array<{ name: string }> } }
    )._meta.fields;
    // A warning enforces nothing, but its hints still name the field.
    expect([...fields].sort((x, y) => (x.name < y.name ? -1 : 1))).toEqual([
      { name: "a", required: false, label: "a" },
      { name: "b", required: false, label: "b" },
      { name: "c", required: false, label: "Cee" },
    ]);
  });

  it("never combines a warning's requirement with a violation's kind on one path", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:size a owl:DatatypeProperty ; rdfs:domain ex:Thing .
ex:t a ex:Thing ; ex:size 3 .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:size ; sh:minCount 1 ; sh:maxCount 5 ; sh:severity sh:Warning ] ;
  sh:property [ sh:path ex:size ; sh:datatype xsd:integer ] .`);
    // The violation's kind types the field; the warning's counts decide
    // neither its cardinality nor whether it is required.
    expect(printSchema(compiled.result.schema)).toContain("  size: Int\n");
    const data = await run(
      compiled,
      `{ thing(uri: "ex:t") { size _meta { field(name: "size") { required singular minCount maxCount } } } }`,
    );
    expect(data.thing).toEqual({
      size: 3,
      _meta: {
        field: {
          required: false,
          singular: true,
          minCount: null,
          maxCount: null,
        },
      },
    });
  });

  it("keeps a property's default cardinality when no shape states a maximum", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:owner a owl:ObjectProperty , owl:FunctionalProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Thing .
ex:links a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Thing .
ex:many a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:t a ex:Thing .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] ;
  sh:property [ sh:path ex:owner ; sh:class ex:Thing ] ;
  sh:property [ sh:path ex:links ; sh:minCount 1 ] ;
  sh:property [ sh:path ex:many ; sh:maxCount 3 ] .`);
    const sdl = printSchema(compiled.result.schema);
    expect(sdl).toContain("  title: String\n");
    expect(sdl).toContain("  owner: Thing\n");
    expect(sdl).toContain("  links(");
    expect(sdl).toContain("  manies: [String!]!");
  });

  it("narrows a singular field to a subclass of an abstract range", async () => {
    const ttl = `
ex:Animal a owl:Class . ex:Cat a owl:Class ; rdfs:subClassOf ex:Animal .
ex:Dog a owl:Class ; rdfs:subClassOf ex:Animal .
ex:Owner a owl:Class .
ex:pet a owl:ObjectProperty , owl:FunctionalProperty ; rdfs:domain ex:Owner ; rdfs:range ex:Animal .
ex:pets a owl:ObjectProperty ; rdfs:domain ex:Owner ; rdfs:range ex:Animal .
ex:c1 a ex:Cat . ex:d1 a ex:Dog . ex:o1 a ex:Owner ; ex:pet ex:c1 ; ex:pets ex:c1 .
ex:OwnerShape sh:targetClass ex:Owner ;
  sh:property [ sh:path ex:pet ; sh:maxCount 1 ; sh:class ex:Cat ] ;
  sh:property [ sh:path ex:pets ; sh:class ex:Cat ] ;
  sh:property [ sh:path ex:pet ; sh:class ex:Animal ] .`;
    const compiled = await setup(ttl);
    const sdl = printSchema(compiled.result.schema);
    expect(sdl).toContain("  pet: Cat\n");
    expect(sdl).toContain("  pets(");
    expect(compiled.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: "V020", severity: "info" }),
    );
    const data = await run(compiled, `{ owner(uri: "ex:o1") { pet { uri } } }`);
    expect(data.owner).toEqual({ pet: { uri: "http://example.org/c1" } });
  });

  it("leaves a narrowing of a concrete range out with a notice", async () => {
    const compiled = await setup(`
ex:Animal a owl:Class . ex:Cat a owl:Class ; rdfs:subClassOf ex:Animal .
ex:Owner a owl:Class .
ex:pet a owl:ObjectProperty , owl:FunctionalProperty ; rdfs:domain ex:Owner ; rdfs:range ex:Animal .
ex:SubOwner a owl:Class ; rdfs:subClassOf ex:Owner .
ex:a1 a ex:Animal . ex:c1 a ex:Cat . ex:o1 a ex:Owner . ex:o2 a ex:SubOwner .
ex:OwnerShape sh:targetClass ex:Owner ; sh:property [ sh:path ex:pet ; sh:maxCount 1 ; sh:class ex:Cat ] .`);
    expect(printSchema(compiled.result.schema)).toContain("  pet: Animal\n");
    expect(
      compiled.result.diagnostics.filter((d) => d.code === "V020"),
    ).toHaveLength(1);
  });

  it("refuses shapes that contradict the ontology or cannot be met", async () => {
    const refused = async (ttl: string) => {
      const store = await boot(ttl);
      const error = await compile(store).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CompilationError);
      return (error as CompilationError).diagnostics
        .filter((d) => d.severity === "error")
        .map((d) => d.code);
    };
    const base = `
ex:Thing a owl:Class . ex:Other a owl:Class . ex:Sub a owl:Class ; rdfs:subClassOf ex:Thing .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:rel a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Thing .
ex:u a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range [ owl:unionOf ( ex:Thing ex:Other ) ] .
ex:t a ex:Thing . ex:o a ex:Other . ex:s a ex:Sub .`;
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:count ; sh:datatype xsd:string ] .`,
      ),
    ).toEqual(["V018"]);
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:rel ; sh:datatype xsd:string ] .`,
      ),
    ).toEqual(["V018"]);
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:u ; sh:datatype xsd:string ] .`,
      ),
    ).toEqual(["V018"]);
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:link ; sh:datatype xsd:string ] .
        ex:link a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:anyURI .`,
      ),
    ).toEqual(["V018"]);
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:count ; sh:datatype ex:Custom ] .`,
      ),
    ).toEqual(["V018"]);
    expect(
      await refused(
        `${base} ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:count ; sh:class ex:Other ] .`,
      ),
    ).toEqual(["V019"]);
    expect(
      await refused(`${base}
        ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:count ; sh:minCount 2 ] .
        ex:T sh:targetClass ex:Sub ; sh:property [ sh:path ex:count ; sh:maxCount 1 ] .`),
    ).toEqual(["V017"]);
  });

  it("accepts a datatype derived from the range, or a base of it, and warns on an unrelated class", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class . ex:Other a owl:Class .
ex:amount a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:decimal .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:small a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:int .
ex:label a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:rel a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Thing .
ex:t a ex:Thing . ex:o a ex:Other .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:amount ; sh:datatype xsd:integer ] ;
  sh:property [ sh:path ex:count ; sh:datatype xsd:nonNegativeInteger ] ;
  sh:property [ sh:path ex:small ; sh:datatype xsd:integer ] ;
  sh:property [ sh:path ex:label ; sh:datatype rdf:langString ] ;
  sh:property [ sh:path ex:rel ; sh:class ex:Other ] .`);
    const codes = compiled.result.diagnostics
      .filter((d) => d.severity !== "info")
      .map((d) => `${d.severity} ${d.code}`);
    expect(codes).not.toContain("error V018");
    // rdf:langString on xsd:string: no value satisfies both strictly, a warning.
    expect(codes).toContain("warning V018");
    expect(codes).toContain("warning V019");
  });

  it("follows a custom datatype to its base before it compares", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:Percent a rdfs:Datatype ; owl:onDatatype ex:Ratio .
ex:Ratio a rdfs:Datatype ; owl:onDatatype xsd:integer .
ex:Loop a rdfs:Datatype ; owl:onDatatype ex:Loop .
ex:Odd a rdfs:Datatype ; owl:onDatatype [] .
ex:Slug a rdfs:Datatype ; owl:onDatatype xsd:string ;
  owl:withRestrictions ( [ xsd:pattern "^[a-z-]+$" ] ) .
ex:share a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:slug a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:t a ex:Thing .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:share ; sh:datatype ex:Percent ] ;
  sh:property [ sh:path ex:slug ; sh:datatype ex:Slug ] .`);
    expect(
      compiled.result.diagnostics.filter((d) => d.code === "V018"),
    ).toEqual([]);
    const store = await boot(`
ex:Thing a owl:Class .
ex:Loop a rdfs:Datatype ; owl:onDatatype ex:Loop .
ex:n a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:t a ex:Thing .
ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:n ; sh:datatype ex:Loop ] .`);
    const error = await compile(store).catch((e: unknown) => e);
    expect(
      (error as CompilationError).diagnostics.map((d) => d.code),
    ).toContain("V018");
  });

  it("refuses to compile when one shape cannot be read, naming it", async () => {
    const store = await boot(`
ex:Thing a owl:Class . ex:t a ex:Thing .
ex:Bad a sh:NodeShape ; sh:targetClass ex:Nothing ;
  sh:property [ sh:path ex:p ; sh:defaultValue [ sh:path ex:q ] ] .`);
    const error = await compile(store).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CompilationError);
    expect((error as CompilationError).message).toContain(
      "the property shape on <http://example.org/p> of <http://example.org/Bad> has a non-constant node expression in sh:defaultValue",
    );
  });

  it("gives a field the hints of the shape with the lowest sh:order, compared as numbers", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:p a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:t a ex:Thing .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:p ; sh:name "B" ; sh:order 2 ] ;
  sh:property [ sh:path ex:p ; sh:name "A" ; sh:order 1.5 ] ;
  sh:property [ sh:path ex:p ; sh:name "C" ; sh:order 10 ] .`);
    const data = await run(
      compiled,
      `{ thing(uri: "ex:t") { _meta { field(name: "p") { label order } } } }`,
    );
    expect(data.thing).toEqual({
      _meta: { field: { label: "A", order: 1.5 } },
    });
  });

  it("weighs a union datatype by its members, on either side, and warns on tagged text both ways", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:IntOrString a rdfs:Datatype ; owl:unionOf ( xsd:integer xsd:string ) .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:code a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range ex:IntOrString .
ex:tagged a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range rdf:langString .
ex:t a ex:Thing .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:count ; sh:datatype ex:IntOrString ] ;
  sh:property [ sh:path ex:code ; sh:datatype xsd:integer ] ;
  sh:property [ sh:path ex:tagged ; sh:datatype xsd:string ] .`);
    const v018 = compiled.result.diagnostics
      .filter((d) => d.code === "V018")
      .map((d) => `${d.severity} ${getLocalName(d.source ?? "")}`);
    expect(v018).toEqual(["warning tagged"]);
    const store = await boot(`
ex:Thing a owl:Class .
ex:IntOrString a rdfs:Datatype ; owl:unionOf ( xsd:integer xsd:string ) .
ex:code a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range ex:IntOrString .
ex:t a ex:Thing .
ex:either a owl:DatatypeProperty ; rdfs:domain ex:Thing ;
  rdfs:range [ owl:unionOf ( xsd:integer xsd:string ) ] .
ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:code ; sh:datatype xsd:boolean ] ;
  sh:property [ sh:path ex:either ; sh:datatype xsd:boolean ] .`);
    const error = await compile(store).catch((e: unknown) => e);
    expect(
      (error as CompilationError).diagnostics
        .filter((d) => d.code === "V018")
        .map((d) => getLocalName(d.source ?? ""))
        .sort(),
    ).toEqual(["code", "either"]);
  });

  it("answers a value-per-language field when no value has the language asked for", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class .
ex:label a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range rdf:langString .
ex:t a ex:Thing ; ex:label "Bonjour"@fr .
ex:u a ex:Thing .
ex:S sh:targetClass ex:Thing ; sh:property [ sh:path ex:label ; sh:maxCount 1 ;
  sh:datatype rdf:langString ; sh:uniqueLang true ] .`);
    const data = await run(
      compiled,
      `{ thing(uri: "ex:t") { label } none: thing(uri: "ex:u") { label } }`,
    );
    expect(data.thing).toEqual({ label: "Bonjour" });
    // No value at all: null.
    expect(data.none).toEqual({ label: null });
  });

  it("accepts shapes that agree with the ontology", async () => {
    const compiled = await setup(`
ex:Thing a owl:Class . ex:Sub a owl:Class ; rdfs:subClassOf ex:Thing .
ex:count a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:integer .
ex:rel a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Sub .
ex:loose a owl:ObjectProperty ; rdfs:domain ex:Thing ; rdfs:range ex:Missing .
ex:free a owl:DatatypeProperty ; rdfs:domain ex:Thing .
ex:t a ex:Thing . ex:s a ex:Sub .
ex:Ghost sh:targetClass ex:NotDeclared ; sh:property [ sh:path ex:count ; sh:minCount 1 ] .
ex:S sh:targetClass ex:Thing ;
  sh:property [ sh:path ex:count ; sh:datatype xsd:int ] ;
  sh:property [ sh:path ex:rel ; sh:class ex:Thing, ex:Sub, ex:NotDeclared ] ;
  sh:property [ sh:path ex:loose ; sh:class ex:Thing ; sh:datatype xsd:boolean ] ;
  sh:property [ sh:path ex:free ; sh:class ex:Thing ; sh:datatype ex:Custom ] .`);
    const sdl = printSchema(compiled.result.schema);
    expect(sdl).toContain("  looses: [Boolean!]!");
    expect(sdl).toContain("  free: String\n");
  });
});

describe("blank property groups", () => {
  const DEFINITIONS = `
ex:Thing a owl:Class .
ex:a a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:b a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:c a owl:DatatypeProperty ; rdfs:domain ex:Thing ; rdfs:range xsd:string .
ex:t a ex:Thing ; ex:a "a" ; ex:b "b" ; ex:c "c" .`;
  // Two unordered blank groups that differ only in what they say, and a
  // property in each: no sh:order and no label to sort them by; and a
  // labelled one, which sorts by its label.
  const SHAPES = [
    'ex:ShapeA a sh:NodeShape ; sh:targetClass ex:Thing ; sh:property [ sh:path ex:b ; sh:group [ a sh:PropertyGroup ; sh:description "kept" ] ] .',
    'ex:ShapeC a sh:NodeShape ; sh:targetClass ex:Thing ; sh:property [ sh:path ex:c ; sh:group [ a sh:PropertyGroup ; rdfs:label "Labelled"@en ] ] .',
    'ex:ShapeB a sh:NodeShape ; sh:targetClass ex:Thing ; sh:property [ sh:path ex:a ; sh:group [ a sh:PropertyGroup ; sh:description "other" ] ] .',
  ];

  it("orders fields the same whatever the order of the files that state the groups", async () => {
    const compileIn = async (order: string[]) => {
      const store = await createStore({
        sources: [
          { content: `${HEAD}${DEFINITIONS}` },
          ...order.map((shape) => ({ content: `${HEAD}${shape}` })),
        ],
        prefixes: PREFIXES,
      });
      stores.push(store);
      const result = await compile(store);
      const { data } = await graphql({
        schema: result.schema,
        source: `{ thing(uri: "ex:t") { _meta { fields { name group { uri } } } } }`,
        contextValue: result.createContext(store),
      });
      return { sdl: result.sdl, fields: JSON.stringify(data) };
    };
    const forward = await compileIn(SHAPES);
    const backward = await compileIn([...SHAPES].reverse());
    expect(backward).toEqual(forward);
    // The groups are kept, each known by what it says.
    expect(forward.fields).toMatch(/urn:ke:group:[0-9a-f]{32}/);
  });
});
