/**
 * Ontology inspection (list + lookup) over the example graph.
 *
 * Asserts the TBox exception: namespaces are grouped with class/property counts,
 * a namespace's class hierarchy carries per-class instance counts from the pack
 * index, `--class` focuses, `--properties` includes properties, and `--full-uris`
 * shows absolute IRIs.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verbKey } from "../../kernel/packs/uniqueness.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import type { VerbSpec } from "../../kernel/spec/types.js";
import { KITCHEN_TTL } from "../../testing/fixtures/packs/kitchen.js";
import { RECIPE_PREFIXES } from "../../testing/fixtures/packs/recipe.js";
import {
  bootFixtureRuntime,
  type FixtureGraph,
} from "../../testing/helpers/fixtureGraph.js";
import { buildFixtureRuntime } from "../../testing/helpers/packRuntime.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { capabilities } from "../index.js";
import { ontologyModule } from "./index.js";
import type { OntologyShowData, OntologySummary } from "./queries.js";

const listVerb = ontologyModule.verbs.find(
  (v) => verbKey(v.path) === "ontology list",
) as VerbSpec;
const lookupVerb = ontologyModule.verbs.find(
  (v) => verbKey(v.path) === "ontology lookup",
) as VerbSpec;
let rt: PragmaRuntime;
beforeAll(async () => {
  ({ rt } = await buildFixtureRuntime({
    ttl: KITCHEN_TTL,
    prefixes: RECIPE_PREFIXES,
  }));
});
afterAll(async () => {
  (await rt.store.get()).store.dispose();
});

describe("ontology list", () => {
  it("groups the ex namespace with class and property counts", async () => {
    const rows = (await listVerb.run({}, rt)) as OntologySummary[];
    const ex = rows.find((r) => r.prefix === "ex");
    expect(ex).toBeDefined();
    expect(ex?.namespace).toBe("https://example.com/recipes#");
    expect(ex?.classCount).toBeGreaterThan(0);
    expect(ex?.propertyCount).toBeGreaterThan(0);
  });
});

describe("ontology lookup (primary by-name read)", () => {
  it("renders the class hierarchy with per-class instance counts from the index", async () => {
    const data = (await lookupVerb.run(
      { prefix: "ex" },
      rt,
    )) as OntologyShowData;
    const bread = data.classes.find((c) => c.uri.endsWith("#Bread"));
    expect(bread?.superclass).toBe("https://example.com/recipes#Bake");
    // Two Bread individuals (Sourdough, Focaccia) in the example graph.
    expect(bread?.instanceCount).toBe(2);
    expect(data.properties).toEqual([]);
  });

  it("--detail detailed folds onto disclosure and includes properties (B5)", async () => {
    // Ontology honours the canonical `--detail` instead of only its bespoke
    // `--properties`: standard/detailed add the properties section.
    const detailed = {
      ...rt,
      globalFlags: { ...rt.globalFlags, detail: "detailed" as const },
    };
    const data = (await lookupVerb.run(
      { prefix: "ex" },
      detailed,
    )) as OntologyShowData;
    expect(data.properties.length).toBeGreaterThan(0);
  });

  it("--detail summary keeps classes only (no properties)", async () => {
    const summary = {
      ...rt,
      globalFlags: { ...rt.globalFlags, detail: "summary" as const },
    };
    const data = (await lookupVerb.run(
      { prefix: "ex" },
      summary,
    )) as OntologyShowData;
    expect(data.properties).toEqual([]);
  });

  it("--class focuses on one class and its properties", async () => {
    const data = (await lookupVerb.run(
      { prefix: "ex", class: "Trait" },
      rt,
    )) as OntologyShowData;
    expect(data.classes.map((c) => c.uri.split(/[#/]/).pop())).toEqual([
      "Trait",
    ]);
    // The focus pulls in properties whose domain is Trait.
    expect(
      data.properties.every(
        (p) => p.domain === "https://example.com/recipes#Trait",
      ),
    ).toBe(true);
    expect(data.properties.length).toBeGreaterThan(0);
    expect(data.focus).toBe("Trait");
  });

  it("--full-uris flag rides on the payload for the renderer", async () => {
    const data = (await lookupVerb.run(
      { prefix: "ex", fullUris: true },
      rt,
    )) as OntologyShowData;
    expect(data.fullUris).toBe(true);
    const llm = lookupVerb.output.formatters.llm(data);
    expect(llm).toContain("https://example.com/recipes#Bread");
  });

  it("rejects an unknown prefix with recovery", async () => {
    await expect(lookupVerb.run({ prefix: "nope" }, rt)).rejects.toThrow(
      /prefix/i,
    );
  });

  // Each refusal ends in the same next call, in both spellings.
  const LIST_RECOVERY = {
    cli: "recipes ontology list",
    mcp: { tool: "ontology_list", params: {} },
  };

  it("an unbound namespace URI recovers to the namespace list", async () => {
    await expect(
      lookupVerb.run({ prefix: "https://nope.example/" }, rt),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
      recovery: LIST_RECOVERY,
    });
  });

  it("a class the namespace does not define recovers to the namespace list", async () => {
    await expect(
      lookupVerb.run({ prefix: "ex", class: "NoSuchClass" }, rt),
    ).rejects.toMatchObject({
      code: "ENTITY_NOT_FOUND",
      recovery: LIST_RECOVERY,
    });
  });
});

describe("ontology lookup counts blank-node instances (A11)", () => {
  // The shipped store models every `ds:Property` value as a blank node, so
  // its 330 instances reported as 0 — and the render then omitted the count
  // bracket entirely, hiding the wrong zero. The class list is the
  // graph-truth surface: it must report named + anonymous instances.
  const TTL = `
@prefix an:   <https://an.test/vocab#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .
an:Widget a owl:Class ; rdfs:label "Widget" .
an:Knob a owl:Class ; rdfs:label "Knob" .
an:name a owl:DatatypeProperty ; rdfs:domain an:Knob ; rdfs:range xsd:string .
an:hasKnob a owl:ObjectProperty ; rdfs:domain an:Widget ; rdfs:range an:Knob .
an:dial a owl:NamedIndividual, an:Widget ;
  an:hasKnob [ a an:Knob ; an:name "volume" ] , [ a an:Knob ; an:name "gain" ] .
`;
  let anonRt: PragmaRuntime;
  beforeAll(async () => {
    ({ rt: anonRt } = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: {
        an: "https://an.test/vocab#",
        owl: "http://www.w3.org/2002/07/owl#",
        rdfs: "http://www.w3.org/2000/01/rdf-schema#",
        xsd: "http://www.w3.org/2001/XMLSchema#",
      },
    }));
  });
  afterAll(async () => {
    (await anonRt.store.get()).store.dispose();
  });

  it("a class whose only instances are blank nodes reports their count", async () => {
    const data = (await lookupVerb.run(
      { prefix: "an" },
      anonRt,
    )) as OntologyShowData;
    const knob = data.classes.find((c) => c.uri.endsWith("Knob"));
    expect(knob?.instanceCount).toBe(2);
    // A class with named instances keeps its named count.
    const widget = data.classes.find((c) => c.uri.endsWith("Widget"));
    expect(widget?.instanceCount).toBe(1);
  });
});

describe("ontology lookup names only IRIs as superclasses, domains and ranges", () => {
  const TTL = `
@prefix an:   <https://an.test/vocab#> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
an:Entity a owl:Class .
an:Device a owl:Class ;
  rdfs:subClassOf an:Entity ,
    [ a owl:Restriction ; owl:onProperty an:partOf ; owl:minCardinality 1 ] .
an:Gadget a owl:Class ;
  rdfs:subClassOf [ a owl:Restriction ; owl:onProperty an:partOf ; owl:maxCardinality 2 ] .
an:partOf a owl:ObjectProperty ;
  rdfs:domain [ a owl:Class ; owl:unionOf ( an:Device an:Gadget ) ] ;
  rdfs:range [ a owl:Class ; owl:unionOf ( an:Entity an:Device ) ] .
`;
  let restrictionRt: PragmaRuntime;
  beforeAll(async () => {
    ({ rt: restrictionRt } = await buildFixtureRuntime({
      ttl: TTL,
      prefixes: {
        an: "https://an.test/vocab#",
        owl: "http://www.w3.org/2002/07/owl#",
        rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      },
    }));
  });
  afterAll(async () => {
    (await restrictionRt.store.get()).store.dispose();
  });

  it("skips an owl:Restriction and keeps the named superclass", async () => {
    const data = (await lookupVerb.run(
      { prefix: "an" },
      restrictionRt,
    )) as OntologyShowData;
    const device = data.classes.find((c) => c.uri.endsWith("#Device"));
    expect(device?.superclass).toBe("https://an.test/vocab#Entity");
    const gadget = data.classes.find((c) => c.uri.endsWith("#Gadget"));
    expect(gadget).toBeDefined();
    expect(gadget?.superclass).toBeUndefined();
  });

  it("omits a blank-node domain and range", async () => {
    const detailed = {
      ...restrictionRt,
      globalFlags: {
        ...restrictionRt.globalFlags,
        detail: "detailed" as const,
      },
    };
    const data = (await lookupVerb.run(
      { prefix: "an" },
      detailed,
    )) as OntologyShowData;
    const partOf = data.properties.find((p) => p.uri.endsWith("#partOf"));
    expect(partOf).toBeDefined();
    expect(partOf?.domain).toBeUndefined();
    expect(partOf?.range).toBeUndefined();
  });
});

describe("ontology_lookup honours detail over MCP (B5)", () => {
  // The CLI B5 cases above seed `globalFlags.detail` and call `lookupVerb.run`
  // directly. Over MCP there are NO global flags — the ONLY detail channel is
  // the per-tool `detail` param the projector injects from the VerbSpec
  // disclosure. Under an AMBIENT config `detail: standard`, a by-name read
  // with no declared disclosure would force the properties section with no
  // per-call escape (the AV-228 MCP-opt-out asymmetry `block`/`standard` lack);
  // declaring disclosure lights the param up, so an agent can ask for
  // classes-only per call and can equally override upward.
  let fixture: FixtureGraph;
  let mcp: Awaited<ReturnType<typeof projectMcp>>;

  beforeAll(async () => {
    // Ambient config detail=standard → origins.detail === "project", so it
    // outranks the verb's `summary` default inside resolvePackDetail.
    fixture = await bootFixtureRuntime({
      ttl: KITCHEN_TTL,
      config: { detail: "standard" },
    });
    mcp = await projectMcp(capabilities, fixture.cwd);
  });

  afterAll(async () => {
    await mcp.cleanup();
    await fixture.dispose();
  });

  it("exposes the primary ontology_lookup tool with the same injected detail param (AV-228 B1)", async () => {
    const tools = await mcp.listTools();
    const lookup = tools.find((t) => t.name === "ontology_lookup");
    expect(lookup).toBeDefined();
    const schema = lookup?.inputSchema as {
      properties?: Record<string, unknown>;
    };
    expect(schema.properties?.detail).toBeDefined();
  });

  it("ontology_lookup honours a per-call detail=summary despite the ambient standard", async () => {
    const result = await mcp.callTool("ontology_lookup", {
      prefix: "ex",
      detail: "summary",
    });
    expect(result.ok).toBe(true);
    const data = result.data as { classes: unknown[]; properties: unknown[] };
    expect(data.classes.length).toBeGreaterThan(0);
    expect(data.properties).toEqual([]);
  });

  it("honours the ambient detail=standard config when no per-call detail is set", async () => {
    // Proves the ambient level really is standard, so the summary case below is
    // a genuine per-call override rather than merely the spec default.
    const result = await mcp.callTool("ontology_lookup", { prefix: "ex" });
    expect(result.ok).toBe(true);
    const data = result.data as { properties: unknown[] };
    expect(data.properties.length).toBeGreaterThan(0);
  });

  it("an explicit detail=detailed overrides upward to include properties", async () => {
    const result = await mcp.callTool("ontology_lookup", {
      prefix: "ex",
      detail: "detailed",
    });
    expect(result.ok).toBe(true);
    const data = result.data as { properties: unknown[] };
    expect(data.properties.length).toBeGreaterThan(0);
  });
});
