import { describe, expect, it } from "vitest";
import loadEngine from "../../node/loadEngine.js";
import { SHACL_PREFIXES } from "../../testing/fixtures.js";
import createStore from "../createStore.js";
import type {
  DescribeShapesOptions,
  ShapeDescription,
  ShapesDescription,
} from "../types.js";

const EX = "http://example.org/";
const SH = "http://www.w3.org/ns/shacl#";

/** Describe the shapes of a Turtle graph with the usual SHACL test prefixes. */
async function describeTurtle(
  ttl: string,
  options?: DescribeShapesOptions,
): Promise<ShapesDescription> {
  const store = await createStore({
    engine: await loadEngine(),
    sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
  });
  return await store.describeShapes(options);
}

/** The shape with an IRI key, failing the test when there is none. */
function shapeOf(description: ShapesDescription, local: string) {
  const shape = description.shapes.find(
    (candidate) => candidate.key === `<${EX}${local}>`,
  );
  expect(shape).toBeDefined();
  return shape as ShapeDescription;
}

describe("describeShapes", () => {
  it("describes targets, properties and constraints with their parameters", async () => {
    const description = await describeTurtle(`
      ex:C a rdfs:Class, sh:NodeShape ; sh:property ex:name .
      ex:S sh:targetClass ex:D ; sh:targetNode ex:a ; sh:targetSubjectsOf ex:p ;
        sh:targetObjectsOf ex:q ; sh:property ex:mode .
      ex:name sh:path ex:name ; sh:minCount 1 ; sh:maxCount 1 ; sh:datatype xsd:string .
      ex:mode sh:path ex:mode ; sh:in ( "fast" "slow" ) .`);
    expect(description.profile).toBe("shacl-1.2");
    // A shape that is also a class targets its instances; under SHACL 1.2
    // every shape also targets the nodes that name it with sh:shape.
    expect(shapeOf(description, "C").targets).toEqual([
      { kind: "class", class: `${EX}C` },
      { kind: "explicit", shape: `${EX}C` },
    ]);
    expect(shapeOf(description, "S")).toMatchObject({
      targets: [
        { kind: "node", node: { termType: "NamedNode", value: `${EX}a` } },
        { kind: "class", class: `${EX}D` },
        { kind: "subjectsOf", predicate: `${EX}p` },
        { kind: "objectsOf", predicate: `${EX}q` },
        { kind: "explicit", shape: `${EX}S` },
      ],
      properties: [`<${EX}mode>`],
      deactivated: false,
      severity: `${SH}Violation`,
    });
    const name = shapeOf(description, "name");
    expect(name.path).toEqual({ kind: "predicate", iri: `${EX}name` });
    expect(
      Object.fromEntries(
        name.constraints.map((constraint) => [
          constraint.component.slice(SH.length),
          constraint.parameters,
        ]),
      ),
    ).toMatchObject({
      MinCountConstraintComponent: {
        [`${SH}minCount`]: [{ termType: "Literal", value: "1" }],
      },
      DatatypeConstraintComponent: {
        [`${SH}datatype`]: [
          {
            termType: "NamedNode",
            value: "http://www.w3.org/2001/XMLSchema#string",
          },
        ],
      },
    });
    expect(shapeOf(description, "mode").constraints).toEqual([
      {
        component: `${SH}InConstraintComponent`,
        severity: `${SH}Violation`,
        parameters: {
          [`${SH}in`]: [
            { termType: "Literal", value: "fast" },
            { termType: "Literal", value: "slow" },
          ],
        },
        shapes: [],
      },
    ]);
    expect(description.shapes.map((shape) => shape.key)).toEqual(
      description.shapes.map((shape) => shape.key).sort(),
    );
  });

  it("names the shapes a logical constraint refers to", async () => {
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ; sh:or ( ex:A ex:B ) .
      ex:A sh:property [ sh:path ex:p ; sh:minCount 1 ] .
      ex:B sh:property [ sh:path ex:q ; sh:minCount 1 ] .`);
    expect(shapeOf(description, "S").constraints).toMatchObject([
      {
        component: `${SH}OrConstraintComponent`,
        parameters: {
          [`${SH}or`]: [
            { termType: "NamedNode", value: `${EX}A` },
            { termType: "NamedNode", value: `${EX}B` },
          ],
        },
        shapes: [`<${EX}A>`, `<${EX}B>`],
      },
    ]);
  });

  it("reads the presentation hints and the groups they name", async () => {
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ; sh:property ex:p, ex:q .
      ex:p sh:path ex:p ; sh:name "Name"@en, "Nom"@fr ; sh:description "What it is called" ;
        sh:order 2 ; sh:group ex:identity ; sh:defaultValue "x" .
      ex:q sh:path ex:q ; sh:order "soon" .
      ex:identity a sh:PropertyGroup ; rdfs:label "Identity", "Identité"@fr ; sh:order 1 .`);
    expect(shapeOf(description, "p")).toMatchObject({
      names: [
        { termType: "Literal", value: "Name", language: "en" },
        { termType: "Literal", value: "Nom", language: "fr" },
      ],
      descriptions: [{ termType: "Literal", value: "What it is called" }],
      order: 2,
      group: `${EX}identity`,
      defaultValues: [{ termType: "Literal", value: "x" }],
      values: [],
    });
    const q = shapeOf(description, "q");
    expect(q.order).toBeUndefined();
    expect(q.group).toBeUndefined();
    expect(description.groups).toEqual([
      {
        key: `<${EX}identity>`,
        id: `${EX}identity`,
        term: { termType: "NamedNode", value: `${EX}identity` },
        labels: [
          { termType: "Literal", value: "Identity" },
          { termType: "Literal", value: "Identité", language: "fr" },
        ],
        order: 1,
      },
    ]);
  });

  it("leaves out a group order that is not a number", async () => {
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ; sh:property ex:p .
      ex:p sh:path ex:p ; sh:group ex:g .
      ex:g a sh:PropertyGroup ; sh:order "" .`);
    expect(description.groups).toHaveLength(1);
    expect(description.groups[0]?.order).toBeUndefined();
  });

  it("reads the shapes under the profile asked for", async () => {
    const ttl = `ex:S sh:targetClass ex:C ; sh:property [ sh:path ex:p ; sh:values ex:v ] ;
      sh:condition ex:K .
      ex:K sh:property [ sh:path ex:k ; sh:minCount 1 ] .`;
    const twelve = await describeTurtle(ttl);
    expect(shapeOf(twelve, "S").conditions).toEqual([`<${EX}K>`]);
    const values = twelve.shapes.find((shape) => shape.values.length > 0);
    expect(values?.values).toEqual([
      { termType: "NamedNode", value: `${EX}v` },
    ]);
    const ten = await describeTurtle(ttl, { profile: "shacl-1.0" });
    expect(ten.profile).toBe("shacl-1.0");
    expect(shapeOf(ten, "S").conditions).toEqual([]);
    expect(ten.shapes.every((shape) => shape.values.length === 0)).toBe(true);
  });

  it("agrees with the validator on deactivated, conditional, warning and reified constraints", async () => {
    const ttl = `
      ex:a a ex:C .
      ex:off sh:targetClass ex:C ; sh:deactivated true ;
        sh:property [ sh:path ex:p1 ; sh:minCount 1 ] .
      ex:when sh:targetClass ex:C ; sh:condition ex:never ;
        sh:property [ sh:path ex:p2 ; sh:minCount 1 ] .
      ex:never sh:property [ sh:path ex:flag ; sh:minCount 1 ] .
      ex:warn sh:targetClass ex:C ; sh:property ex:warnProp .
      ex:warnProp sh:path ex:p3 ; sh:minCount 1 ; sh:severity sh:Warning .
      ex:reified sh:targetClass ex:C ; sh:property ex:reifiedProp .
      ex:reifiedProp sh:path ex:p4 ;
        sh:minCount 1 {| sh:deactivated true |} ;
        sh:maxCount 0 {| sh:severity sh:Info |} .
      ex:a ex:p4 1 .`;
    for (const profile of ["shacl-1.2", "shacl-1.0"] as const) {
      const store = await createStore({
        engine: await loadEngine(),
        sources: [{ content: `${SHACL_PREFIXES}\n${ttl}` }],
      });
      const description = await store.describeShapes({ profile });
      const report = await store.validate({ profile });

      // What the description says decides; what the validator reports follows.
      const off = shapeOf(description, "off");
      expect(off.deactivated).toBe(true);
      const warn = shapeOf(description, "warnProp");
      expect(warn.constraints[0]?.severity).toBe(`${SH}Warning`);
      const reported = report.results.map((result) => [
        result.path?.kind === "predicate"
          ? result.path.iri.slice(EX.length)
          : "",
        result.severity.slice(SH.length),
      ]);
      expect(reported).not.toContainEqual(["p1", "Violation"]);
      expect(reported).toContainEqual(["p3", "Warning"]);

      const reifiedComponents = shapeOf(description, "reifiedProp").constraints;
      if (profile === "shacl-1.2") {
        // Conditions hold back ex:when; the reifier switches minCount off and
        // lowers maxCount to an info.
        expect(shapeOf(description, "when").conditions).toEqual([
          `<${EX}never>`,
        ]);
        expect(reported).not.toContainEqual(["p2", "Violation"]);
        expect(reifiedComponents).toMatchObject([
          {
            component: `${SH}MaxCountConstraintComponent`,
            severity: `${SH}Info`,
          },
        ]);
        expect(reported).toContainEqual(["p4", "Info"]);
      } else {
        // SHACL 1.0 reads neither conditions nor reifiers.
        expect(shapeOf(description, "when").conditions).toEqual([]);
        expect(reported).toContainEqual(["p2", "Violation"]);
        expect(reifiedComponents.map((c) => c.severity)).toEqual([
          `${SH}Violation`,
          `${SH}Violation`,
        ]);
        expect(reported).toContainEqual(["p4", "Violation"]);
      }
    }
  });

  it("gives each shape an id: a named shape its IRI, a blank one a stable digest", async () => {
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ; sh:property [ sh:path ex:p ; sh:minCount 1 ] .`);
    expect(shapeOf(description, "S").id).toBe(`${EX}S`);
    const blank = description.shapes.find((shape) =>
      shape.key.startsWith("_:"),
    );
    expect(blank?.id).toMatch(/^urn:ke:shape:[0-9a-f]{32}$/);
    const again = await describeTurtle(`
      ex:S sh:property [ sh:minCount 1 ; sh:path ex:p ] ; sh:targetClass ex:C .`);
    expect(again.shapes.find((shape) => shape.key.startsWith("_:"))?.id).toBe(
      blank?.id,
    );
  });

  it("keeps a property shape at its own severity, whatever its node shape's", async () => {
    const store = await createStore({
      engine: await loadEngine(),
      sources: [
        {
          content: `${SHACL_PREFIXES}
            ex:a a ex:C .
            ex:S sh:targetClass ex:C ; sh:severity sh:Warning ;
              sh:property [ sh:path ex:p ; sh:minCount 1 ] .`,
        },
      ],
    });
    const description = await store.describeShapes();
    const report = await store.validate();
    expect(shapeOf(description, "S").severity).toBe(`${SH}Warning`);
    const property = description.shapes.find((shape) =>
      shape.key.startsWith("_:"),
    );
    // SHACL: severity is not inherited through sh:property.
    expect(property?.constraints[0]?.severity).toBe(`${SH}Violation`);
    expect(report.results.map((r) => r.severity)).toEqual([`${SH}Violation`]);
  });

  it("lists shapes, their properties and constraints in an order no blank-node label decides", async () => {
    const shapes = (order: string[]) => `
      ex:S sh:targetClass ex:C ;
        ${order.join(" ;\n        ")} .`;
    const a = await describeTurtle(
      shapes([
        "sh:property [ sh:path ex:p ; sh:minCount 1 ; sh:class ex:K, ex:L ; sh:node [ sh:datatype xsd:string ] ]",
        "sh:property [ sh:path ex:q ; sh:maxCount 2 ]",
        'sh:property [ sh:path ex:r ; sh:name "R" ]',
      ]),
    );
    const b = await describeTurtle(
      shapes([
        'sh:property [ sh:path ex:r ; sh:name "R" ]',
        "sh:property [ sh:path ex:q ; sh:maxCount 2 ]",
        "sh:property [ sh:node [ sh:datatype xsd:string ] ; sh:class ex:L, ex:K ; sh:minCount 1 ; sh:path ex:p ]",
      ]),
    );
    const view = (d: ShapesDescription) => {
      const byKey = new Map(d.shapes.map((shape) => [shape.key, shape.id]));
      return d.shapes.map((shape) => ({
        id: shape.id,
        properties: shape.properties.map((key) => byKey.get(key)),
        constraints: shape.constraints.map(
          (c) =>
            // A blank parameter's label is load-local; its place is not.
            `${c.component} ${JSON.stringify(c.parameters, (_key, value) =>
              value?.termType === "BlankNode" ? "_" : value,
            )}`,
        ),
      }));
    };
    expect(view(a)).toEqual(view(b));
  });

  it("identifies and orders blank groups by what they say, never by their labels in the store", async () => {
    const groups = [
      'sh:property [ sh:path ex:p ; sh:group [ a sh:PropertyGroup ; sh:description "first" ] ]',
      'sh:property [ sh:path ex:q ; sh:group [ a sh:PropertyGroup ; sh:description "second" ] ]',
      'sh:property [ sh:path ex:r ; sh:group [ a sh:PropertyGroup ; rdfs:label "Zed" ] ]',
      // A blank value in what a group says counts as "_", not as its label.
      "sh:property [ sh:path ex:s ; sh:group [ a sh:PropertyGroup ; sh:name [] ] ]",
    ];
    const view = (d: ShapesDescription) => ({
      groups: d.groups.map((group) => group.id),
      shapes: d.shapes.map((shape) => [shape.path, shape.group]),
    });
    const forward = await describeTurtle(
      `ex:S sh:targetClass ex:C ;\n${groups.join(" ;\n")} .`,
    );
    const backward = await describeTurtle(
      `ex:S sh:targetClass ex:C ;\n${[...groups].reverse().join(" ;\n")} .`,
    );
    expect(view(forward)).toEqual(view(backward));
    // Unlabelled groups (ordered by digest) before a labelled one? No: by
    // labels first, an empty label list sorting before "Zed".
    expect(forward.groups.map((g) => g.labels[0]?.value)).toEqual([
      undefined,
      undefined,
      undefined,
      "Zed",
    ]);
    for (const group of forward.groups) {
      expect(group.id).toMatch(/^urn:ke:group:[0-9a-f]{32}$/);
    }
    // Each property shape names its group by that identity.
    expect(forward.shapes.flatMap((shape) => shape.group ?? []).sort()).toEqual(
      forward.groups.map((g) => g.id).sort(),
    );
  });

  it("gives a blank group this id", async () => {
    // The id is stored by whoever reads it, so it is held as written: a
    // change here changes the id of every blank group of every graph.
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ;
        sh:property [ sh:path ex:p ; sh:group [ a sh:PropertyGroup ;
          rdfs:label "Détails" ; sh:order 2 ; sh:description "What it is" ] ] .`);
    expect(description.groups.map((group) => group.id)).toEqual([
      "urn:ke:group:68e81c37c6264eba4daf7101f4265dc4",
    ]);
  });

  it("lists a blank group after named ones, by its labels", async () => {
    const description = await describeTurtle(`
      ex:S sh:targetClass ex:C ;
        sh:property [ sh:path ex:p ; sh:group [ a sh:PropertyGroup ; rdfs:label "Blank" ] ] ;
        sh:property [ sh:path ex:q ; sh:group ex:named ] .
      ex:named a sh:PropertyGroup .`);
    expect(
      description.groups.map((group) => group.labels[0]?.value ?? group.key),
    ).toEqual([`<${EX}named>`, "Blank"]);
    expect(description.groups[0]?.id).toBe(`${EX}named`);
  });

  it("refuses what the validator refuses", async () => {
    await expect(
      describeTurtle(`ex:a sh:node ex:b . ex:b sh:node ex:a .`),
    ).rejects.toThrow("recursive shapes are not supported");
  });
});

describe("shapes read from one graph", () => {
  it("describes only the shapes of the graph asked for", async () => {
    const store = await createStore({
      engine: await loadEngine(),
      sources: [
        {
          content: `${SHACL_PREFIXES}\nex:Def sh:targetClass ex:C ; sh:property [ sh:path ex:p ; sh:minCount 1 ] .`,
          graph: "urn:ke:definitions",
        },
        {
          content: `${SHACL_PREFIXES}\nex:Data sh:targetClass ex:C ; sh:property [ sh:path ex:q ; sh:minCount 1 ] .`,
        },
      ],
    });
    const all = await store.describeShapes();
    const one = await store.describeShapes({ graph: "urn:ke:definitions" });
    const named = (d: ShapesDescription) =>
      d.shapes.flatMap((shape) =>
        shape.term.termType === "NamedNode" ? [shape.term.value] : [],
      );
    expect(named(all).sort()).toEqual([`${EX}Data`, `${EX}Def`]);
    expect(named(one)).toEqual([`${EX}Def`]);
  });
});

describe("a parameter the store cannot use", () => {
  it.each([
    [
      "an sh:pattern that is not a regular expression",
      'sh:pattern "(["',
      'has an sh:pattern "([" that is not a regular expression the store can run',
    ],
    [
      "sh:flags the store does not know",
      'sh:pattern "x" ; sh:flags "z"',
      'has an sh:pattern "x" with sh:flags "z" that is not a regular expression the store can run',
    ],
    ["an sh:node that is a literal", 'sh:node "ex:K"', "sh:node needs a shape"],
    ["an sh:not that is a literal", 'sh:not "ex:K"', "sh:not needs a shape"],
    [
      "an sh:flags letter SPARQL does not define",
      'sh:pattern "x" ; sh:flags "q"',
      'has an sh:pattern "x" with sh:flags "q" that is not a regular expression the store can run',
    ],
    [
      "a range bound that is not a literal",
      "sh:minInclusive ex:x",
      "sh:minInclusive needs a literal",
    ],
  ])("refuses %s, naming the shape", async (_, parameter, message) => {
    const ttl = `${SHACL_PREFIXES}
      ex:a a ex:C ; ex:p "x" .
      ex:S sh:targetClass ex:C ; sh:property [ sh:path ex:p ; ${parameter} ] .`;
    const store = await createStore({
      engine: await loadEngine(),
      sources: [{ content: ttl }],
      validation: "report",
    });
    await expect(store.describeShapes()).rejects.toThrow(message);
    // A store that validates itself records a run that could not complete.
    expect(store.validation?.results).toEqual([]);
    expect(store.validation?.error).toContain(message);
    expect(store.validation?.error).toContain(
      `the property shape on <${EX}p> of <${EX}S>`,
    );
  });
});
