import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertInterfaceType,
  assertNonNullType,
  assertObjectType,
  assertScalarType,
  buildSchema,
  Kind,
} from "graphql";
import { describe, expect, it } from "vitest";
import {
  CONTRACT_SCHEMA_PATH,
  readContractSdl,
  resolveContractSchemaPath,
} from "./contractSdl.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const shippedSchema = join(packageRoot, "schema/contract.graphql");

describe("resolveContractSchemaPath", () => {
  it("resolves the source layout: src/lib is two levels below the root", () => {
    expect(resolveContractSchemaPath(join(packageRoot, "src/lib"))).toBe(
      shippedSchema,
    );
  });

  it("resolves the build layout: dist/esm/lib is three levels below the root", () => {
    // dist/esm/lib need not exist on disk — resolve() is pure path math — and
    // the source candidate (dist/schema/contract.graphql) genuinely misses,
    // so this exercises the second probe.
    expect(resolveContractSchemaPath(join(packageRoot, "dist/esm/lib"))).toBe(
      shippedSchema,
    );
  });

  it("throws, naming both candidates, when neither exists", () => {
    // The failure mode this guards is a published package whose `files` lost
    // schema/. Returning a path in that case produces an ENOENT naming a
    // directory chosen by which probe ran last, which sends the reader to the
    // wrong place; the throw names both and says what their absence means.
    const nowhere = "/nowhere/definitely/missing/src/lib";
    let message = "";
    try {
      resolveContractSchemaPath(nowhere);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("@canonical/prism-contract");
    expect(message).toContain(
      "/nowhere/definitely/missing/schema/contract.graphql",
    );
    expect(message).toContain("/nowhere/definitely/schema/contract.graphql");
  });
});

describe("readContractSdl", () => {
  it("points at a file that exists", () => {
    expect(existsSync(CONTRACT_SCHEMA_PATH)).toBe(true);
    expect(CONTRACT_SCHEMA_PATH.endsWith("contract.graphql")).toBe(true);
  });

  it("returns SDL that parses into a valid schema", () => {
    const schema = buildSchema(readContractSdl());
    expect(schema.getQueryType()?.name).toBe("Query");
  });
});

describe("the shipped contract SDL", () => {
  it("declares the unconditional structural surface", () => {
    const schema = buildSchema(readContractSdl());
    for (const name of [
      "Node",
      "PageInfo",
      "NodeConnection",
      "NodeEdge",
      "Ontology",
      "OntologyClass",
      "ClassProperty",
      "OntologyProperty",
      "PropertyKind",
      "EntityMeta",
      "EntitySlots",
      "EntityFact",
      "EntityText",
      "OntologyClassConnection",
      "OntologyClassEdge",
      "ClassPropertyConnection",
      "ClassPropertyEdge",
      "OntologyPropertyConnection",
      "OntologyPropertyEdge",
    ]) {
      expect(
        schema.getType(name) ?? null,
        `missing type ${name}`,
      ).not.toBeNull();
    }
  });

  it("keeps Node to identity plus self-description and nothing else", () => {
    const schema = buildSchema(readContractSdl());
    const node = assertInterfaceType(schema.getType("Node"));
    expect(Object.keys(node.getFields())).toEqual(["uri", "_meta"]);
    expect(String(node.getFields().uri?.type)).toBe("ID!");
    expect(String(node.getFields()._meta?.type)).toBe("EntityMeta!");
  });

  it("puts the descriptive quartet behind _meta, each with lang defaulting to en", () => {
    const schema = buildSchema(readContractSdl());
    const meta = assertObjectType(schema.getType("EntityMeta"));
    const fields = meta.getFields();
    // title is total; the other three are asserted-only and nullable.
    expect(String(fields.title?.type)).toBe("String!");
    expect(String(fields.label?.type)).toBe("String");
    expect(String(fields.comment?.type)).toBe("String");
    expect(String(fields.definition?.type)).toBe("String");
    for (const name of ["title", "label", "comment", "definition"]) {
      const lang = fields[name]?.args.find((arg) => arg.name === "lang");
      expect(String(lang?.type), `${name}(lang:)`).toBe("String");
      // Read off the AST, not off the argument object: v16 exposes the coerced
      // default as `arg.defaultValue`, v17 as `arg.default`, and this package
      // supports both. `astNode.defaultValue` is a ValueNode in either.
      const fallback = lang?.astNode?.defaultValue;
      expect(fallback?.kind, `${name}(lang:) default kind`).toBe(Kind.STRING);
      expect(
        fallback?.kind === Kind.STRING ? fallback.value : undefined,
        `${name}(lang:) default`,
      ).toBe("en");
    }
    // ...plus the self-description triple.
    expect(String(fields.type?.type)).toBe("OntologyClass!");
    expect(String(fields.fields?.type)).toBe("[ClassProperty!]!");
    expect(String(fields.field?.type)).toBe("ClassProperty");
  });

  it("puts the compact form on _meta, not on Node, and makes it total", () => {
    // RULING PIN: `uri` is the ABSOLUTE IRI and stays the only identity; the
    // compact form is a DERIVED display value, so it lives behind `_meta`
    // (where derived things go) and never beside `uri` on the interface —
    // which the "identity plus self-description and nothing else" test above
    // pins from the other side. String! because it is total: prefixed, else
    // the absolute IRI, else the type name for a value with no IRI.
    const schema = buildSchema(readContractSdl());
    const meta = assertObjectType(schema.getType("EntityMeta"));
    expect(String(meta.getFields().curie?.type)).toBe("String!");
    // No `lang` — a CURIE is not a lexical form, so it takes no arguments.
    expect(meta.getFields().curie?.args).toEqual([]);
  });

  it("asks every node the same eight questions, behind _meta", () => {
    const schema = buildSchema(readContractSdl());
    const meta = assertObjectType(schema.getType("EntityMeta"));
    expect(String(meta.getFields().slots?.type)).toBe("EntitySlots!");
    const slots = assertObjectType(schema.getType("EntitySlots"));
    const fields = slots.getFields();
    expect(
      Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [
          name,
          String(field.type),
        ]),
      ),
    ).toEqual({
      label: "String!",
      category: "String!",
      description: "EntityText",
      facts: "[EntityFact!]!",
      location: "EntityFact",
      parent: "EntityFact",
      status: "EntityFact",
      version: "EntityFact",
    });
    // The three prose slots take a language like the descriptive fields do;
    // facts take a count, three unless the caller says otherwise.
    for (const name of ["label", "category", "description"]) {
      const lang = fields[name]?.args.find((arg) => arg.name === "lang");
      const fallback = lang?.astNode?.defaultValue;
      expect(
        fallback?.kind === Kind.STRING ? fallback.value : undefined,
        `${name}(lang:) default`,
      ).toBe("en");
    }
    const first = fields.facts?.args.find((arg) => arg.name === "first");
    expect(String(first?.type)).toBe("Int");
    const count = first?.astNode?.defaultValue;
    expect(count?.kind === Kind.INT ? count.value : undefined).toBe("3");
  });

  it("gives a fact a total value and, for an IRI, the node it names", () => {
    const schema = buildSchema(readContractSdl());
    const fact = assertObjectType(schema.getType("EntityFact"));
    const fields = fact.getFields();
    expect(Object.keys(fields)).toEqual(["name", "value", "node"]);
    expect(String(fields.name?.type)).toBe("String!");
    expect(String(fields.value?.type)).toBe("String!");
    expect(fields.value?.args.map((arg) => arg.name)).toEqual(["lang"]);
    expect(String(fields.node?.type)).toBe("Node");
  });

  it("gives a text the things it mentions", () => {
    const schema = buildSchema(readContractSdl());
    const text = assertObjectType(schema.getType("EntityText"));
    const fields = text.getFields();
    expect(
      Object.fromEntries(
        Object.entries(fields).map(([name, field]) => [
          name,
          String(field.type),
        ]),
      ),
    ).toEqual({ text: "String!", mentions: "[Node!]!" });
  });

  it("pages every TBox list as a typed connection by first and after", () => {
    const schema = buildSchema(readContractSdl());
    const lists: [string, string, string][] = [
      ["Ontology", "classes", "OntologyClassConnection!"],
      ["Ontology", "properties", "OntologyPropertyConnection!"],
      ["OntologyClass", "superclasses", "OntologyClassConnection!"],
      ["OntologyClass", "subclasses", "OntologyClassConnection!"],
      ["OntologyClass", "properties", "ClassPropertyConnection!"],
    ];
    for (const [typeName, fieldName, connection] of lists) {
      const field = assertObjectType(schema.getType(typeName)).getFields()[
        fieldName
      ];
      expect(String(field?.type), `${typeName}.${fieldName}`).toBe(connection);
      expect(
        field?.args.map((arg) => `${arg.name}: ${String(arg.type)}`),
        `${typeName}.${fieldName}`,
      ).toEqual(["first: Int", "after: String"]);
    }
    for (const [base, node] of [
      ["OntologyClass", "OntologyClass!"],
      ["ClassProperty", "ClassProperty!"],
      ["OntologyProperty", "OntologyProperty!"],
    ]) {
      const edge = assertObjectType(schema.getType(`${base}Edge`)).getFields();
      expect(String(edge.node?.type)).toBe(node);
      expect(String(edge.cursor?.type)).toBe("String!");
      const connection = assertObjectType(
        schema.getType(`${base}Connection`),
      ).getFields();
      expect(String(connection.edges?.type)).toBe(`[${base}Edge!]!`);
      expect(String(connection.pageInfo?.type)).toBe("PageInfo!");
    }
  });

  it("searches by text into a node connection, paged by first and after, in a language", () => {
    const schema = buildSchema(readContractSdl());
    const search = schema.getQueryType()?.getFields().search;
    expect(String(search?.type)).toBe("NodeConnection!");
    expect(
      search?.args.map((arg) => `${arg.name}: ${String(arg.type)}`),
    ).toEqual(["text: String!", "first: Int", "after: String", "lang: String"]);
    const fallback = search?.args.find((arg) => arg.name === "lang")?.astNode
      ?.defaultValue;
    expect(fallback?.kind === Kind.STRING ? fallback.value : undefined).toBe(
      "en",
    );
  });

  it("gives ClassProperty the name field(name:) accepts", () => {
    // RULING PIN: `fields` hands back ClassProperty rows and `field(name:)`
    // takes a name, so without this a consumer had to reconstruct the name
    // from `property.uri` through naming rules it does not own (pluralization
    // is decided by PER-CLASS cardinality, so it genuinely cannot).
    const schema = buildSchema(readContractSdl());
    const classProperty = assertObjectType(schema.getType("ClassProperty"));
    expect(String(classProperty.getFields().name?.type)).toBe("String!");
    const meta = assertObjectType(schema.getType("EntityMeta"));
    const lookupArg = meta
      .getFields()
      .field?.args.find((a) => a.name === "name");
    // The two must agree, or `fields { name }` cannot feed `field(name:)`.
    expect(String(lookupArg?.type)).toBe("String!");
  });

  it("makes OntologyClass a Node; OntologyProperty stays a non-Node with ID identity", () => {
    const schema = buildSchema(readContractSdl());
    const ontologyClass = assertObjectType(schema.getType("OntologyClass"));
    expect(ontologyClass.getInterfaces().map((i) => i.name)).toEqual(["Node"]);
    expect(String(ontologyClass.getFields()._meta?.type)).toBe("EntityMeta!");
    // The asymmetry is scope, not principle: the property side has identity
    // (uri: ID!) but no _meta and no Node membership.
    const ontologyProperty = assertObjectType(
      schema.getType("OntologyProperty"),
    );
    expect(ontologyProperty.getInterfaces()).toEqual([]);
    expect(String(ontologyProperty.getFields().uri?.type)).toBe("ID!");
    expect(ontologyProperty.getFields()._meta).toBeUndefined();
  });

  it("exposes the universal root fields and nothing ontology-specific", () => {
    const schema = buildSchema(readContractSdl());
    const query = schema.getQueryType();
    expect(Object.keys(query?.getFields() ?? {})).toEqual([
      "node",
      "ontologies",
      "ontology",
      "ontologyClass",
      "ontologyProperty",
      "search",
    ]);
  });

  it("takes String!, not ID!, for the TBox convenience lookups", () => {
    // RULING PIN: ontologyClass(uri:)/ontologyProperty(uri:) accept the
    // PREFIXED form and live client operations declare `$uri: String!`.
    // Promoting the argument to ID! would invalidate them. node(id:) is the
    // strict lookup and stays ID!.
    const schema = buildSchema(readContractSdl());
    const fields = schema.getQueryType()?.getFields() ?? {};
    for (const name of ["ontologyClass", "ontologyProperty"]) {
      const arg = fields[name]?.args.find((a) => a.name === "uri");
      const inner = assertScalarType(assertNonNullType(arg?.type).ofType);
      expect(inner.name, `${name}(uri:)`).toBe("String");
    }
    const nodeArg = fields.node?.args.find((a) => a.name === "id");
    expect(String(nodeArg?.type)).toBe("ID!");
  });

  it("omits the incremental-delivery directives", () => {
    const schema = buildSchema(readContractSdl());
    expect(schema.getDirective("defer") ?? null).toBeNull();
    expect(schema.getDirective("stream") ?? null).toBeNull();
  });

  it("omits ontology-derived types and provider extension fields", () => {
    const schema = buildSchema(readContractSdl());
    for (const name of ["Component", "Job", "CodeStandard", "Lens"]) {
      expect(
        schema.getType(name) ?? null,
        `unexpected type ${name}`,
      ).toBeNull();
    }
    // acceptanceCriteria/completionGuidance are annotation-derived provider
    // extensions — deliberately absent from the base.
    const property = assertObjectType(schema.getType("OntologyProperty"));
    expect(property.getFields().acceptanceCriteria).toBeUndefined();
    expect(property.getFields().completionGuidance).toBeUndefined();
  });
});
