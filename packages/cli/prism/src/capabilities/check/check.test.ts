/**
 * `check` — the four checks on the example catalogue, read where it is
 * installed, and on projects broken in each of the four ways.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readContractSdl } from "@canonical/prism-contract";
import { runTask } from "@canonical/task/node";
import { buildSchema, graphql } from "graphql";
import { afterEach, describe, expect, it } from "vitest";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { PackDeclaration } from "../../kernel/config/types.js";
import { executeVerb } from "../../kernel/project/cli/dispatch.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import { packDir } from "../../kernel/runtime/paths.js";
import type { GlobalFlags } from "../../kernel/runtime/types.js";
import type { CapabilityModule } from "../../kernel/spec/index.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { projectMcp } from "../../testing/helpers/projectMcp.js";
import { runAdd } from "../packages/runVerbs.js";
import { checkFormatters } from "./check.render.js";
import { checkModule } from "./check.verb.js";
import { checkServedSchema } from "./checkContract.js";
import { lineOf } from "./checkPackages.js";
import { runCheck } from "./runCheck.js";
import type { CheckData } from "./types.js";

const CATALOGUE = dirname(
  createRequire(import.meta.url).resolve(
    "@canonical/catalogue-example/package.json",
  ),
);

const checkVerb = checkModule.verbs[0] as (typeof checkModule.verbs)[number];
const NO_MUTATION = { dryRun: false, undo: false, yes: false };

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A temporary folder, removed after the test. */
function temp(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `check-${name}-`));
  temps.push(dir);
  return dir;
}

/** A project naming `packs`, with its runtime. */
function project(
  packs: readonly PackDeclaration[],
  flags: GlobalFlags = TEST_FLAGS,
) {
  const cwd = temp("project");
  writeFileSync(
    join(cwd, PROJECT_CONFIG_FILENAME),
    `export default ${JSON.stringify({ packs })};\n`,
  );
  return bootRuntime(flags, cwd);
}

/** A package made of the given files (path relative to its root → content). */
function pkg(files: Readonly<Record<string, string>>): string {
  const root = temp("package");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** The packs in the cache. */
const cachedPacks = (): string[] => {
  const dir = dirname(packDir("x"));
  return existsSync(dir) ? readdirSync(dir).sort() : [];
};

const status = (data: CheckData) =>
  Object.fromEntries(data.steps.map((step) => [step.id, step.status]));

const ONTOLOGY = `@prefix fx: <https://fixture.example/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
fx:Item a owl:Class ; rdfs:label "Item" .
fx:name a owl:DatatypeProperty , owl:FunctionalProperty ; rdfs:domain fx:Item .
fx:note a owl:DatatypeProperty , owl:FunctionalProperty ; rdfs:domain fx:Item .
`;

const MANIFEST = JSON.stringify({ name: "fixture", version: "0.1.0" });

describe("check — the example catalogue", () => {
  it("passes every check and exits 0", async () => {
    const runtime = project([
      {
        name: "catalogue-example",
        source: `file://${CATALOGUE}`,
      },
    ]);
    const outcome = await executeVerb(checkVerb, {}, NO_MUTATION, runtime);
    expect(outcome.exitCode).toBe(0);
    const data = await runCheck(runtime);
    expect(status(data)).toEqual({
      configuration: "pass",
      packages: "pass",
      contract: "pass",
      shapes: "pass",
    });
    expect(data.failures).toBe(0);
    // Seven classes have records.
    expect(data.steps[2]?.summary).toMatch(/in each of 7 class/);
    // Its two deliberate warnings are reported and do not fail it.
    expect(data.steps[3]?.summary).toBe("0 violation(s), 2 warning(s), 0 info");
    // Its superclasses have things below them: no class is reported empty.
    expect(
      data.steps[2]?.findings.filter((f) => f.severity === "warning"),
    ).toEqual([]);
    expect(data.warnings).toBe(2);
  }, 60_000);
});

describe("check — a project broken in each of the four ways", () => {
  it("fails the configuration when a package is not found, and skips the rest", async () => {
    const runtime = project([
      { name: "gone", source: "file:///nowhere/at/all" },
    ]);
    const outcome = await executeVerb(checkVerb, {}, NO_MUTATION, runtime);
    expect(outcome.exitCode).toBe(1);
    const data = await runCheck(runtime);
    expect(status(data)).toEqual({
      configuration: "fail",
      packages: "skip",
      contract: "skip",
      shapes: "skip",
    });
    expect(data.steps[0]?.findings[0]).toMatchObject({
      severity: "failure",
      package: "gone",
    });
  });

  it("fails the configuration when it does not load, or names no package", async () => {
    const broken = project([]);
    writeFileSync(
      join(broken.cwd, PROJECT_CONFIG_FILENAME),
      "export default {{;\n",
    );
    expect(status(await runCheck(broken)).configuration).toBe("fail");
    const empty = await runCheck(project([]));
    expect(empty.steps[0]?.summary).toBe("no packages are configured");
  });

  it("fails a manifest the package commands' parser refuses", async () => {
    const root = pkg({
      "prism.json": JSON.stringify({ name: "x", version: "0.1.0", extra: 1 }),
      "definitions/o.ttl": ONTOLOGY,
    });
    const data = await runCheck(
      project([{ name: "x", source: `file://${root}` }]),
    );
    expect(data.steps[0]?.status).toBe("fail");
    expect(data.steps[0]?.findings[0]).toMatchObject({
      package: "x",
      file: "prism.json",
      message: expect.stringContaining("extra"),
    });
  });

  it("fails a declared pack whose manifest names folders the build does not read", async () => {
    const root = pkg({
      "prism.json": JSON.stringify({
        name: "x",
        version: "0.1.0",
        data: "records",
      }),
      "definitions/o.ttl": ONTOLOGY,
      "records/items.ttl": "",
    });
    const data = await runCheck(
      project([{ name: "x", source: `file://${root}` }]),
    );
    expect(data.steps[0]?.findings.map((f) => f.message)).toEqual([
      "names records as its data folder, but a pack the configuration declares is read from data/; add it as a package instead, so its manifest is read",
    ]);
  });

  it("reads an added package through its manifest's folders, at the version the lock pins", async () => {
    const runtime = project([]);
    const root = join(runtime.cwd, "pkg");
    for (const [path, content] of Object.entries({
      "prism.json": JSON.stringify({
        name: "fixture",
        version: "0.1.0",
        data: "records",
      }),
      "definitions/o.ttl": ONTOLOGY,
      "records/items.ttl": `@prefix fx: <https://fixture.example/> .
fx:a a fx:Item ; fx:name "A" ; fx:colour "red" .
`,
    })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    await runTask(await runAdd({ source: "./pkg" }, runtime));
    const added = await runCheck(bootRuntime(TEST_FLAGS, runtime.cwd));
    expect(added.steps[0]?.summary).toBe(
      "1 of 1 package(s) found, at the versions the lock pins",
    );
    expect(
      added.steps[1]?.findings.map((f) => `${f.file} ${f.message}`),
    ).toEqual([
      "records/items.ttl fx:colour is a property no package's definitions define (used 1 time)",
    ]);

    // An edit the lock does not know is refused, as a build refuses it.
    writeFileSync(join(root, "records", "more.ttl"), "");
    const drifted = await runCheck(bootRuntime(TEST_FLAGS, runtime.cwd));
    expect(drifted.steps[0]).toMatchObject({
      status: "fail",
      summary: "the packages do not match the lock",
    });
  }, 60_000);

  it("fails a graph with no records in its data, and warns of a concrete class with none", async () => {
    const data = await runCheck(
      project([
        {
          name: "fixture",
          source: `file://${pkg({
            "prism.json": MANIFEST,
            "definitions/o.ttl": `${ONTOLOGY}fx:Level a owl:Class .
fx:high a fx:Level .
`,
          })}`,
        },
      ]),
    );
    // An individual in the definitions is not a record.
    expect(data.steps[1]?.findings).toContainEqual({
      severity: "failure",
      message:
        "The packages hold no records: no file in a data folder says what a thing is.",
    });
    expect(data.steps[2]?.findings).toContainEqual({
      severity: "warning",
      thing: "fx:Item",
      message: "is a class with no things",
    });
  }, 60_000);

  it("reports a shape the engine refuses to compile under shapes, not the contract", async () => {
    const data = await runCheck(
      project([
        {
          name: "fixture",
          source: `file://${pkg({
            "prism.json": MANIFEST,
            "definitions/o.ttl": ONTOLOGY,
            "definitions/shapes.ttl": `@prefix fx: <https://fixture.example/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
fx:ItemShape a sh:NodeShape ; sh:targetClass fx:Item ;
  sh:property [ sh:path fx:name ; sh:minCount 2 ; sh:maxCount 1 ] .
`,
            "data/items.ttl": `@prefix fx: <https://fixture.example/> .
fx:a a fx:Item ; fx:name "A" .
`,
          })}`,
        },
      ]),
    );
    expect(status(data)).toMatchObject({ contract: "skip", shapes: "fail" });
    expect(data.steps[3]?.findings[0]?.message).toMatch(/^V017/);
  }, 60_000);

  it("leaves no pack of its own in the cache", async () => {
    const before = cachedPacks();
    const data = await runCheck(
      project([
        {
          name: "fixture",
          source: `file://${pkg({
            "prism.json": MANIFEST,
            "definitions/o.ttl": ONTOLOGY,
            "data/items.ttl": `@prefix fx: <https://fixture.example/> .
fx:unique-${Date.now()} a fx:Item ; fx:name "Only here" .
`,
          })}`,
        },
      ]),
    );
    expect(data.passed).toBe(true);
    expect(cachedPacks()).toEqual(before);
  }, 60_000);

  it("names the package, file and line of a parse error, and skips the build", async () => {
    const root = pkg({
      "prism.json": MANIFEST,
      "definitions/o.ttl": ONTOLOGY,
      "data/items.ttl": `@prefix fx: <https://fixture.example/> .\nfx:a a fx:Item ;\n  fx:name "unterminated .\n`,
    });
    const data = await runCheck(
      project([{ name: "fixture", source: `file://${root}` }]),
    );
    expect(status(data)).toMatchObject({
      packages: "fail",
      contract: "skip",
      shapes: "skip",
    });
    expect(data.steps[1]?.findings[0]).toMatchObject({
      package: "fixture",
      file: "data/items.ttl",
      line: 3,
    });
  });

  it("fails data that uses a class or property no package defines", async () => {
    const root = pkg({
      "prism.json": MANIFEST,
      "definitions/o.ttl": ONTOLOGY,
      "data/items.ttl": `@prefix fx: <https://fixture.example/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
fx:a a fx:Item ; fx:name "A" ; fx:colour "red" ; rdfs:label "A" .
fx:b a fx:Gadget ; fx:name "B" ; fx:colour "blue" .
`,
    });
    const data = await runCheck(
      project([{ name: "fixture", source: `file://${root}` }]),
    );
    expect(data.steps[1]?.status).toBe("fail");
    expect(
      data.steps[1]?.findings.map((f) => `${f.file}:${f.line} ${f.message}`),
    ).toEqual([
      "data/items.ttl:3 fx:colour is a property no package's definitions define (used 2 times)",
      "data/items.ttl:4 fx:Gadget is a class no package's definitions define (used 1 time)",
    ]);
    // Undefined terms do not stop the build: the contract is still checked.
    expect(data.steps[2]?.status).toBe("pass");
  }, 60_000);

  it("fails a term a standard vocabulary does not define, wherever it is written", async () => {
    const root = pkg({
      "prism.json": MANIFEST,
      "definitions/o.ttl": `@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
${ONTOLOGY}fx:size a owl:DatatypeProperty ; rdfs:range xsd:strng .
`,
      "data/items.ttl": `@prefix fx: <https://fixture.example/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
fx:a rdf:tpye fx:Item ; fx:name "A" ; rdfs:lable "A" .
fx:b a fx:Item ; rdf:_2 fx:a .
`,
    });
    const data = await runCheck(
      project([{ name: "fixture", source: `file://${root}` }]),
    );
    expect(
      data.steps[1]?.findings.map((f) => `${f.file}:${f.line} ${f.message}`),
    ).toEqual([
      "data/items.ttl:4 rdf:tpye is not a term of its vocabulary (used 1 time)",
      "data/items.ttl:4 rdfs:lable is not a term of its vocabulary (used 1 time)",
      "definitions/o.ttl:8 xsd:strng is not a term of its vocabulary (used 1 time)",
    ]);
  }, 60_000);

  it("accepts every term the engine reads, and points a finding at the line that uses it", async () => {
    const shaclDir = fileURLToPath(
      new URL(
        "../../../node_modules/@canonical/ke/dist/esm/lib/shacl",
        import.meta.url,
      ),
    );
    const engineTerms = new Set<string>();
    for (const file of readdirSync(shaclDir).filter((f) => f.endsWith(".js"))) {
      for (const match of readFileSync(join(shaclDir, file), "utf-8").matchAll(
        /\$\{SH\}([A-Za-z]+)/g,
      )) {
        engineTerms.add(`sh:${match[1]}`);
      }
    }
    expect(engineTerms.size).toBeGreaterThan(20);
    const root = pkg({
      "prism.json": MANIFEST,
      "definitions/o.ttl": `${ONTOLOGY}@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix graphql: <https://pragma.canonical.com/graphql#> .
fx:name graphql:nonNull true ; graphql:searchable true .
fx:report sh:conformanceDisallows sh:Warning .
${[...engineTerms].map((term, i) => `fx:s${i} ${term} fx:x .`).join("\n")}
`,
      "data/items.ttl": `@prefix fx: <https://fixture.example/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
fx:colour a owl:DatatypeProperty .
fx:a a fx:Item ; fx:name "A" ;
  fx:colour "red" .
`,
    });
    const data = await runCheck(
      project([{ name: "fixture", source: `file://${root}` }]),
    );
    expect(
      data.steps[1]?.findings.map((f) => `${f.file}:${f.line} ${f.message}`),
    ).toEqual([
      "data/items.ttl:5 fx:colour is a property no package's definitions define (used 1 time)",
    ]);
  }, 60_000);

  it("does not let data define the terms it uses", async () => {
    const root = pkg({
      "prism.json": MANIFEST,
      "definitions/o.ttl": ONTOLOGY,
      "data/items.ttl": `@prefix fx: <https://fixture.example/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
fx:colour a owl:DatatypeProperty .
fx:a a fx:Item ; fx:name "A" ; fx:colour "red" .
`,
    });
    const data = await runCheck(
      project([{ name: "fixture", source: `file://${root}` }]),
    );
    expect(data.steps[1]?.findings.map((f) => f.message)).toEqual([
      "fx:colour is a property no package's definitions define (used 1 time)",
    ]);
  }, 60_000);

  it("fails the contract when the served schema lacks a contract field", async () => {
    const step = await checkServedSchema(
      buildSchema("type Query { node(id: ID!): String }"),
      async () => ({ data: null }),
      {},
    );
    expect(step.status).toBe("fail");
    expect(step.summary).toBe("the schema does not satisfy the contract");
    expect(step.findings.length).toBeGreaterThan(0);
  });

  it("fails the contract when a contract field does not answer", async () => {
    const schema = buildSchema(readContractSdl());
    const step = await checkServedSchema(
      schema,
      (source) =>
        graphql({
          schema,
          source,
          rootValue: {
            ontologies: () => {
              throw new Error("the ontologies cannot be read");
            },
          },
        }) as never,
      {},
    );
    expect(step.status).toBe("fail");
    expect(step.findings[0]?.message).toBe("the ontologies cannot be read");
  });

  describe("reading a provider's paged lists", () => {
    const schema = buildSchema(readContractSdl());
    const buildPage = <T>(nodes: T[], endCursor: string | null) => ({
      edges: nodes.map((node) => ({ node, cursor: "c" })),
      pageInfo: {
        hasNextPage: endCursor !== null,
        hasPreviousPage: false,
        startCursor: null,
        endCursor,
      },
    });
    const buildEmptyClass = (
      uri: string,
      subclasses = buildPage<unknown>([], null),
    ) => ({
      uri,
      isAbstract: false,
      instanceCount: 0,
      subclasses: () => subclasses,
      properties: () => buildPage([], null),
      instances: () => buildPage([], null),
    });
    const run = (classes: (after: string | null) => unknown, extra = {}) =>
      checkServedSchema(
        schema,
        (source, variables) =>
          graphql({
            schema,
            source,
            variableValues: variables as never,
            rootValue: {
              ontologies: () => [{ prefix: "fx" }],
              ontology: () => ({
                properties: () => buildPage([], null),
                classes: (args: { after: string | null }) =>
                  classes(args.after),
              }),
              ...extra,
            },
          }) as never,
        {},
      );

    it("stops at a page that repeats an item, and says so", async () => {
      const step = await run(() =>
        buildPage([buildEmptyClass("https://fx.example/A")], "again"),
      );
      expect(step.findings.map((f) => f.message)).toContain(
        'ontology(prefix: "fx") classes: a page repeats an item already read; its cursors do not resume',
      );
    });

    it("stops after the most pages it reads, and says so", async () => {
      let turn = 0;
      const step = await run(() => {
        turn += 1;
        return buildPage(
          [buildEmptyClass(`https://fx.example/C${turn}`)],
          `c${turn}`,
        );
      });
      expect(step.findings.map((f) => f.message)).toContain(
        'ontology(prefix: "fx") classes: more than 1000 pages; stopped reading',
      );
    }, 60_000);

    it("searches for a sample's label cut to 256 code units, never inside a character", async () => {
      const sources: string[] = [];
      const label = "\u{1F600}".repeat(200);
      await checkServedSchema(
        schema,
        (source, variables) => {
          sources.push(source);
          return graphql({
            schema,
            source,
            variableValues: variables as never,
            rootValue: {
              ontologies: () => [{ prefix: "fx" }],
              ontology: () => ({
                properties: () =>
                  buildPage([{ uri: "https://fx.example/p" }], null),
                classes: () =>
                  buildPage(
                    [
                      {
                        ...buildEmptyClass("https://fx.example/A"),
                        instanceCount: 1,
                        instances: () =>
                          buildPage(
                            [
                              {
                                // The contract's one concrete Node type.
                                __typename: "OntologyClass",
                                uri: "https://fx.example/a",
                                _meta: { slots: { label } },
                              },
                            ],
                            null,
                          ),
                      },
                    ],
                    null,
                  ),
              }),
            },
          }) as never;
        },
        {},
      );
      const asked = sources.find((source) => source.includes("search(text:"));
      expect(asked).toContain(`search(text: "${"\u{1F600}".repeat(128)}")`);
    });

    it("reads a class's further pages of subclasses", async () => {
      const step = await run(
        () =>
          buildPage(
            [
              buildEmptyClass(
                "https://fx.example/A",
                buildPage([{ uri: "https://fx.example/B" }], "b"),
              ),
              buildEmptyClass("https://fx.example/B"),
            ],
            null,
          ),
        {
          ontologyClass: () => ({
            subclasses: () =>
              buildPage([{ uri: "https://fx.example/C" }], null),
          }),
        },
      );
      // Neither class has things, below it or of its own: two warnings.
      expect(step.findings.map((f) => f.severity)).toEqual([
        "warning",
        "warning",
      ]);
    });
  });

  it("fails on a shape violation, and reports a warning without failing", async () => {
    const shapes = `@prefix fx: <https://fixture.example/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
fx:ItemShape a sh:NodeShape ;
  sh:targetClass fx:Item ;
  sh:property [ sh:path fx:name ; sh:minCount 1 ; sh:maxCount 1 ;
    sh:message "An item needs a name." ] ,
  [ sh:path fx:note ; sh:minCount 1 ; sh:maxCount 1 ; sh:severity sh:Warning ] .
`;
    const records = (
      withName: boolean,
    ) => `@prefix fx: <https://fixture.example/> .
fx:a a fx:Item ; fx:name "A" .
fx:b a fx:Item${withName ? ' ; fx:name "B"' : ""} .
`;
    const failing = await runCheck(
      project([
        {
          name: "fixture",
          source: `file://${pkg({ "prism.json": MANIFEST, "definitions/o.ttl": ONTOLOGY, "definitions/shapes.ttl": shapes, "data/items.ttl": records(false) })}`,
        },
      ]),
    );
    const step = failing.steps[3];
    expect(step?.status).toBe("fail");
    expect(step?.summary).toBe("1 violation(s), 2 warning(s), 0 info");
    expect(step?.findings).toContainEqual({
      severity: "failure",
      thing: "fx:b",
      property: "fx:name",
      message: "An item needs a name.",
    });

    const passing = await runCheck(
      project([
        {
          name: "fixture",
          source: `file://${pkg({ "prism.json": MANIFEST, "definitions/o.ttl": ONTOLOGY, "definitions/shapes.ttl": shapes, "data/items.ttl": records(true) })}`,
        },
      ]),
    );
    expect(passing.steps[3]?.status).toBe("pass");
    expect(passing.failures).toBe(0);
    expect(passing.warnings).toBe(2);
  }, 60_000);
});

describe("check — rendering and the exit code", () => {
  const data: CheckData = {
    steps: [
      {
        id: "configuration",
        status: "pass",
        summary: "1 of 1 package(s) found",
        findings: [],
      },
      {
        id: "packages",
        status: "fail",
        summary: "2 file(s) in 1 package(s) read",
        findings: [
          {
            severity: "failure",
            package: "p",
            file: "data/a.ttl",
            line: 3,
            message: "Parser error",
          },
        ],
      },
      {
        id: "contract",
        status: "skip",
        summary: "skipped: a file does not parse",
        findings: [],
      },
      {
        id: "shapes",
        status: "skip",
        summary: "skipped: a file does not parse",
        findings: Array.from({ length: 12 }, (_, i) => ({
          severity: "warning" as const,
          thing: `fx:t${i}`,
          property: "fx:p",
          message: "m",
        })),
      },
    ],
    passed: false,
    failures: 1,
    warnings: 12,
  };

  it("names the package, file and line, and caps the warnings it lists", () => {
    const plain = checkFormatters.plain(data);
    expect(plain).toContain("p data/a.ttl:3: Parser error");
    expect(plain).toContain("warning: fx:t0 fx:p: m");
    expect(plain).not.toContain("fx:t10");
    expect(plain).toContain("and 2 more warning(s)");
    expect(checkFormatters.llm(data)).toContain(
      "  - p data/a.ttl:3: Parser error",
    );
    expect(JSON.parse(checkFormatters.json(data))).toEqual(data);
  });

  it("removes control characters a package's text carries before printing it", () => {
    const hostile: CheckData = {
      passed: false,
      steps: [
        {
          id: "shapes",
          status: "fail",
          summary: "1 violation(s)",
          findings: [
            {
              severity: "failure",
              thing: "fx:a",
              message: "\u001b]0;owned\u0007A name is needed\u202e.",
            },
          ],
        },
      ],
      failures: 1,
      warnings: 0,
    };
    for (const text of [
      checkFormatters.plain(hostile),
      checkFormatters.llm(hostile),
    ]) {
      expect(text).toContain("fx:a: ]0;ownedA name is needed.");
      for (const unsafe of ["\u001b", "\u0007", "\u202e"]) {
        expect(text.includes(unsafe)).toBe(false);
      }
    }
  });

  it("exits 1 on a failure on every format, with the data rendered", async () => {
    expect(checkFormatters.failed?.(data)).toBe(true);
    expect(
      checkFormatters.failed?.({ ...data, passed: true, failures: 0 }),
    ).toBe(false);
    const runtime = project(
      [{ name: "gone", source: "file:///nowhere/at/all" }],
      { ...TEST_FLAGS, format: "json" },
    );
    const outcome = await executeVerb(checkVerb, {}, NO_MUTATION, runtime);
    expect(outcome.exitCode).toBe(1);
    expect(JSON.parse(outcome.stdout ?? "")).toMatchObject({
      ok: true,
      data: { passed: false, failures: 1 },
    });
  });

  it("marks a failed verdict as an error on MCP, with the data kept", async () => {
    const verdict = {
      name: "verdict",
      verbs: [
        {
          path: ["verdict"],
          summary: "Report a verdict.",
          params: [],
          output: {
            formatters: {
              plain: () => "",
              llm: () => "",
              json: (d: unknown) => JSON.stringify(d),
              failed: (d: unknown) => !(d as { passed: boolean }).passed,
            },
          },
          capability: {
            needsStore: false,
            mutates: false,
            mcp: { expose: true },
          },
          run: async () => ({ passed: false }),
        },
      ],
    } as unknown as CapabilityModule;
    const mcp = await projectMcp([verdict], temp("mcp"));
    const result = await mcp.callToolResult("verdict");
    expect(result.isError).toBe(true);
    const first = result.content[0] as { text: string };
    expect(JSON.parse(first.text)).toMatchObject({
      ok: true,
      data: { passed: false },
    });
  });

  it("reads the first line a parser message names", () => {
    expect(
      lineOf("Parser error between line 3 column 11 and line 5 column 1"),
    ).toBe(3);
    expect(lineOf("Parser error at line 1 between columns 1 and 5")).toBe(1);
    expect(lineOf("no position")).toBeUndefined();
  });
});
