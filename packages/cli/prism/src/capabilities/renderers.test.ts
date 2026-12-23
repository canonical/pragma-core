/**
 * The formatters of `graph connect`, `graph query`, `ontology`, `skill` and
 * `upgrade`, pinned
 * against literal answers in each register — the cases no graph in this
 * suite reaches on its own (a refused pair, a truncated set of paths, a blank
 * node, an empty CONSTRUCT, an offline registry, an install with no
 * sanctioned upgrade command).
 */

import chalk from "chalk";
import { beforeAll, describe, expect, it } from "vitest";
import { connectFormatters } from "./graph/connect.render.js";
import type { ConnectResult } from "./graph/connect.types.js";
import { queryFormatters } from "./graph/query.render.js";
import {
  ontologyListFormatters,
  ontologyShowFormatters,
} from "./ontology/render.js";
import { skillListFormatters, skillLookupFormatters } from "./skill/render.js";
import type { UpgradeData } from "./upgrade/types.js";
import { upgradeFormatters } from "./upgrade/upgrade.render.js";

beforeAll(() => {
  chalk.level = 0;
});

const bread = {
  value: "https://example.invalid/bread",
  prefixed: "ex:bread",
  title: "Bread",
};
const flour = { value: "https://example.invalid/flour", prefixed: "ex:flour" };
const madeOf = {
  value: "https://example.invalid/madeOf",
  prefixed: "ex:madeOf",
};

const base: Omit<ConnectResult, "connected" | "paths" | "pathCount" | "hops"> =
  {
    a: { input: "ex:bread", term: bread, relatable: true },
    b: { input: "ex:flour", term: flour, relatable: true },
    sharedRosters: [],
    hopLimit: 4,
    rosterThreshold: 20,
    packs: [],
  };

describe("graph connect formatters", () => {
  it("draws each path step by step, both directions, and says when it truncated", () => {
    const data: ConnectResult = {
      ...base,
      connected: true,
      hops: 2,
      pathCount: 3,
      truncated: true,
      packs: ["@example/bakery"],
      paths: [
        {
          steps: [
            {
              from: bread,
              predicate: madeOf,
              direction: "forward",
              to: { value: "b0", addressable: false },
            },
            {
              from: { value: "b0", addressable: false },
              predicate: madeOf,
              direction: "reverse",
              to: flour,
            },
          ],
        },
      ],
    };
    const out = connectFormatters.plain(data);
    expect(out).toContain("ex:bread (Bread)  <->  ex:flour");
    expect(out).toContain("Connected in 2 relation hops, by 3 shortest paths.");
    expect(out).toContain("Path 1 (2 hops)");
    expect(out).toContain("ex:bread (Bread)  --ex:madeOf->  [record b0]");
    expect(out).toContain("[record b0]  <-ex:madeOf--  ex:flour");
    expect(out).toContain(
      "Showing 1 of 3 shortest paths — raise --paths for the rest.",
    );
    expect(out).toContain("Packs searched: @example/bakery");
    expect(JSON.parse(connectFormatters.llm(data))).toEqual(data);
    expect(JSON.parse(connectFormatters.json(data))).toEqual(data);
  });

  it("names each way of being unconnected, with the rosters behind it", () => {
    const roster = {
      side: "subjects",
      predicate: madeOf,
      node: flour,
      members: 30,
    } as const;
    const noRelation = connectFormatters.plain({
      ...base,
      connected: false,
      unconnectedBecause: "endpoint-carries-no-relation",
      hops: null,
      pathCount: 0,
      paths: [],
      b: {
        input: "ex:flour",
        term: flour,
        relatable: false,
        classifiedBy: [roster],
      },
    });
    expect(noRelation).toContain(
      "Not connectable: one endpoint carries no relation",
    );
    expect(noRelation).toContain(
      "ex:flour carries no relation. It is classified by:",
    );
    expect(noRelation).toContain("ex:madeOf -> ex:flour  (30 members)");
    expect(noRelation).toContain("Packs searched: none recorded");

    const rosters = connectFormatters.plain({
      ...base,
      connected: false,
      unconnectedBecause: "shares-only-rosters",
      hops: null,
      pathCount: 0,
      paths: [],
      sharedRosters: [{ ...roster, side: "objects" }],
    });
    expect(rosters).toContain(
      "The two share membership, which is not a relation.",
    );
    expect(rosters).toContain("ex:flour -> ex:madeOf  (30 members)");
    expect(rosters).toContain(
      "A roster is answered by the noun's own list verb",
    );

    const far = connectFormatters.plain({
      ...base,
      connected: false,
      hops: null,
      pathCount: 0,
      paths: [],
    });
    expect(far).toContain("no relation path between them within the hop limit");
  });
});

describe("graph query formatters", () => {
  const select = {
    type: "select",
    bindings: [{ s: "ex:bread", label: "Bread" }, { s: "ex:flour" }],
  } as never;
  const empty = {
    type: "select",
    bindings: [],
    unknownPrefixes: [{ prefix: "zz", iri: "https://zz.invalid/" }],
  } as never;
  const ask = { type: "ask", result: true } as never;
  const triples = {
    type: "construct",
    triples: [
      { subject: "ex:a", predicate: "ex:says", object: "two\n  lines" },
    ],
  } as never;
  const noTriples = { type: "construct", triples: [] } as never;

  it("renders SELECT rows in each register", () => {
    expect(queryFormatters.plain(select)).toBe(
      "s\tlabel\nex:bread\tBread\nex:flour\t",
    );
    expect(queryFormatters.llm(select)).toBe(
      "| s | label |\n| --- | --- |\n| ex:bread | Bread |\n| ex:flour |  |",
    );
    expect(JSON.parse(queryFormatters.json(select))).toEqual(select);
  });

  it("explains an empty SELECT on the notice, naming an invented prefix", () => {
    expect(queryFormatters.plain(empty)).toBe("");
    const notice = queryFormatters.notice?.(empty, "cli") ?? "";
    expect(notice).toContain("No results: the query ran and matched nothing.");
    expect(notice).toContain(
      "Prefix `zz:` <https://zz.invalid/> is not a namespace",
    );
    expect(queryFormatters.llm(empty)).toContain("No results");
    expect(JSON.parse(queryFormatters.json(empty))).not.toHaveProperty(
      "unknownPrefixes",
    );
  });

  it("renders ASK and CONSTRUCT, folding a multi-line literal onto its line", () => {
    expect(queryFormatters.plain(ask)).toBe("ASK: true");
    expect(queryFormatters.llm(ask)).toBe("**ASK** → true");
    expect(queryFormatters.notice?.(ask, "cli")).toBeUndefined();
    expect(queryFormatters.plain(triples)).toBe("ex:a\tex:says\ttwo lines");
    expect(queryFormatters.llm(triples)).toBe("- ex:a\tex:says\ttwo lines");
    expect(queryFormatters.plain(noTriples)).toBe("");
    expect(queryFormatters.notice?.(noTriples, "cli")).toBe("No triples.");
    expect(queryFormatters.llm(noTriples)).toBe("No triples.");
  });
});

describe("upgrade formatters", () => {
  const data = (over: Partial<UpgradeData>): UpgradeData =>
    ({
      pm: "npm",
      kind: "global",
      current: "1.0.0",
      latest: "1.1.0",
      offline: false,
      alreadyLatest: false,
      executed: false,
      ...over,
    }) as UpgradeData;

  it("says when the registry cannot be reached", () => {
    const offline = data({ offline: true, latest: undefined });
    expect(upgradeFormatters.plain(offline)).toContain(
      "Cannot reach the registry",
    );
    expect(upgradeFormatters.llm(offline)).toBe(
      "Upgrade check failed: cannot reach the registry.",
    );
  });

  it("says when it is already latest", () => {
    const latest = data({ alreadyLatest: true, latest: "1.0.0" });
    expect(upgradeFormatters.plain(latest)).toContain(
      "Already at the latest version (1.0.0).",
    );
    expect(upgradeFormatters.llm(latest)).toBe(
      "Already at the latest version (1.0.0).",
    );
  });

  it("reports a run, a command to run, and an install with none", () => {
    const ran = data({ executed: true, command: "npm i -g x" });
    expect(upgradeFormatters.plain(ran)).toContain("Ran: npm i -g x");
    expect(upgradeFormatters.plain(ran)).toContain("Updated to 1.1.0.");
    expect(upgradeFormatters.llm(ran)).toBe("Upgraded: 1.0.0 → 1.1.0");
    const run = data({ command: "npm i -g x" });
    expect(upgradeFormatters.plain(run)).toContain("Run: npm i -g x");
    expect(upgradeFormatters.llm(run)).toBe(
      "Update available: 1.0.0 → 1.1.0 (`npm i -g x`)",
    );
    const linked = data({ guidance: "it is a linked checkout." });
    expect(upgradeFormatters.plain(linked)).toContain(
      "No automatic upgrade for this install: it is a linked checkout.",
    );
    expect(upgradeFormatters.llm(linked)).toBe(
      "Update available: 1.0.0 → 1.1.0 — it is a linked checkout.",
    );
    expect(JSON.parse(upgradeFormatters.json(linked))).toMatchObject({
      pm: "npm",
    });
  });
});

describe("ontology formatters", () => {
  const show = {
    prefix: "owl",
    namespace: "http://www.w3.org/2002/07/owl#",
    focus: "Thing",
    fullUris: false,
    classes: [
      {
        uri: "http://www.w3.org/2002/07/owl#Thing",
        label: "Thing",
        superclass: "http://www.w3.org/2000/01/rdf-schema#Resource",
        instanceCount: 3,
      },
      {
        uri: "http://www.w3.org/2002/07/owl#Nothing",
        label: "Nothing",
        instanceCount: 0,
      },
    ],
    properties: [
      {
        uri: "http://www.w3.org/2002/07/owl#sameAs",
        label: "same as",
        type: "object",
        domain: "http://www.w3.org/2002/07/owl#Thing",
        range: "http://www.w3.org/2002/07/owl#Thing",
      },
      {
        uri: "http://www.w3.org/2002/07/owl#versionInfo",
        label: "version info",
        type: "datatype",
      },
    ],
  } as const;

  it("lists ontologies in each register", () => {
    const rows = [
      {
        prefix: "owl",
        namespace: "http://www.w3.org/2002/07/owl#",
        classCount: 2,
        propertyCount: 1,
      },
    ] as never;
    expect(ontologyListFormatters.plain(rows)).toBe(
      "owl  owl:  2 classes, 1 properties",
    );
    expect(ontologyListFormatters.llm(rows)).toContain("## Ontologies (1)");
    expect(JSON.parse(ontologyListFormatters.json(rows))).toEqual(rows);
  });

  it("shows classes and properties, compacted or full, with a focus", () => {
    const plain = ontologyShowFormatters.plain(show as never);
    expect(plain).toContain("owl: owl: — Thing");
    expect(plain).toContain("  Thing (owl:Thing) extends rdfs:Resource [3]");
    expect(plain).toContain("  Nothing (owl:Nothing)");
    expect(plain).toContain(
      "  same as (owl:sameAs) (object) domain: owl:Thing range: owl:Thing",
    );
    const llm = ontologyShowFormatters.llm({
      ...show,
      fullUris: true,
    } as never);
    expect(llm).toContain("### Classes");
    expect(llm).toContain(
      "- version info (http://www.w3.org/2002/07/owl#versionInfo) (datatype)",
    );
    const bare = ontologyShowFormatters.plain({
      ...show,
      focus: undefined,
      classes: [],
      properties: [],
    } as never);
    expect(bare).not.toContain("Classes:");
    expect(
      JSON.parse(ontologyShowFormatters.json(show as never)),
    ).toMatchObject({ prefix: "owl" });
  });
});

describe("skill formatters", () => {
  const skill = {
    name: "proof",
    description: "Proof a dough.",
    frontmatter: { prompt: true, license: "MIT" },
    instructions: "Leave it warm.",
  } as never;

  it("lists skills, and guides on none through the notice", () => {
    expect(skillListFormatters.plain([skill])).toBe(
      "proof (prompt)  Proof a dough.",
    );
    expect(skillListFormatters.llm([skill])).toContain(
      "- **proof** (prompt) — Proof a dough.",
    );
    expect(skillListFormatters.notice?.([skill], "cli")).toBeUndefined();
    expect(skillListFormatters.notice?.([], "cli")).toContain(
      "No skills found.",
    );
    expect(skillListFormatters.llm([])).toContain("## Skills (0)");
    expect(JSON.parse(skillListFormatters.json([skill]))).toHaveLength(1);
  });

  it("looks one up with its prompt, license and instructions", () => {
    const plain = skillLookupFormatters.plain(skill);
    expect(plain).toContain("registers as an MCP prompt");
    expect(plain).toContain("license: MIT");
    expect(plain).toContain("Leave it warm.");
    expect(skillLookupFormatters.llm(skill)).toBe(
      "## proof\n\nProof a dough.\n\nLeave it warm.",
    );
    const bare = { name: "x", description: "d", frontmatter: {} } as never;
    expect(skillLookupFormatters.plain(bare)).not.toContain("license");
    expect(skillLookupFormatters.llm(bare)).toBe("## x\n\nd");
    expect(JSON.parse(skillLookupFormatters.json(skill))).toMatchObject({
      name: "proof",
    });
  });
});
