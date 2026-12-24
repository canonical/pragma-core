/**
 * `serve` — the flags; the policy the listening thread applies (host names,
 * path, methods, content type, origins); the executor a worker runs (the
 * contract and the conformance corpus through it, the cheap bounds on
 * hostile documents, the value budget, the answer size, masking); the worker
 * pool (deadline, budget, a replaced worker); and the process: one ready
 * line, a query over a real socket, a rebuilt store served, a clean stop.
 */

import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStore, DEFINITIONS_GRAPH } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { ARTIFACT_VERSION, compile } from "@canonical/ke-graphql";
import { satisfiesContract } from "@canonical/prism-contract";
import {
  CONFORMANCE_CORPUS,
  type ConformanceExecute,
  checkContractFields,
  checkCorpusSlots,
} from "@canonical/prism-contract/testing";
import { runTask } from "@canonical/task/node";
import {
  buildClientSchema,
  buildSchema,
  getIntrospectionQuery,
  printSchema,
} from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import { PragmaError } from "../../kernel/error/index.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import {
  packIsComplete,
  readManifest,
} from "../../kernel/runtime/graphpack/manifest.js";
import {
  DATA_FILE,
  DATA_FILE_SHA256,
} from "../../kernel/runtime/graphpack/types.js";
import writePackData from "../../kernel/runtime/graphpack/writePackData.js";
import { resolvePackDir } from "../../kernel/runtime/loadSession.js";
import {
  copyPackAsOlderFormat,
  OLDER_FORMAT,
} from "../../testing/helpers/copyPackAsOlderFormat.js";
import { corpusToTurtle } from "../../testing/helpers/corpusTurtle.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { runCli } from "../../testing/helpers/runCli.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { GRAPHQL_PATH, LOOPBACK_HOSTS, MAX_FIELDS } from "./constants.js";
import { createExecutor } from "./createExecutor.js";
import { bodyProblem, createServeHandler } from "./createServeHandler.js";
import { createWorkerPool } from "./createWorkerPool.js";
import { listen } from "./listen.js";
import { type OpenedPack, openPack } from "./openPack.js";
import { allowedHosts, readServeOptions } from "./runServe.js";
import type { ServeExecute, ServePolicy, ServeRequest } from "./types.js";

const CATALOGUE = dirname(
  createRequire(import.meta.url).resolve(
    "@canonical/catalogue-example/package.json",
  ),
);

const ENTRY = fileURLToPath(new URL("../../testing/entry.ts", import.meta.url));

/** The built worker: a worker thread under Node runs emitted JavaScript. */
const BUILT_WORKER = new URL(
  "../../../dist/src/capabilities/serve/serveWorker.js",
  import.meta.url,
);

const POLICY: ServePolicy = {
  path: GRAPHQL_PATH,
  origins: ["http://localhost:5173"],
  hosts: [...LOOPBACK_HOSTS],
  timeoutMs: 5_000,
};

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const temp = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `serve-${name}-`));
  temps.push(dir);
  return dir;
};

/** Write a package made of `files`, and return its root. */
function pkg(files: Readonly<Record<string, string>>): string {
  const root = temp("package");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** A project whose one package is `root`, with its store built. */
async function builtProject(
  root: string,
): Promise<{ cwd: string; dir: string }> {
  const cwd = temp("project");
  writeFileSync(
    join(cwd, PROJECT_CONFIG_FILENAME),
    `export default ${JSON.stringify({ packs: [{ name: "fixture", source: `file://${root}` }] })};\n`,
  );
  const runtime = bootRuntime(TEST_FLAGS, cwd);
  await runTask(await buildUpdateTask(runtime));
  const { dir } = await resolvePackDir({
    cwd,
    loadConfig: runtime.loadConfig,
  });
  return { cwd, dir };
}

/** A POST to the handler, as a client on `origin` would send it. */
function post(
  query: string,
  headers: Record<string, string> = {},
  body: string = JSON.stringify({ query }),
): Request {
  return new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "127.0.0.1:5175",
      ...headers,
    },
    body,
  });
}

/** A request body for a query. */
const served = (query: string, variables?: object): ServeRequest => ({
  body: JSON.stringify({ query, variables }),
});

/** Reach an executor as the contract's conformance tools do. */
const conformanceOf =
  (
    execute: (request: ServeRequest) => Promise<{ body: string }>,
  ): ConformanceExecute =>
  async (query, variables) =>
    JSON.parse((await execute(served(query, variables))).body);

describe("serve — flags", () => {
  it("listens on 127.0.0.1, port 5175, with no other origin or host, by default", () => {
    const options = readServeOptions({});
    expect(options).toEqual({
      hostname: "127.0.0.1",
      port: 5175,
      origins: [],
      allowHosts: [],
    });
    expect(allowedHosts(options)).toEqual(["localhost", "127.0.0.1", "[::1]"]);
  });

  it("allows the address it listens on, and the names allowed by hand", () => {
    expect(allowedHosts(readServeOptions({ hostname: "127.0.0.2" }))).toContain(
      "127.0.0.2",
    );
    expect(allowedHosts(readServeOptions({ hostname: "::1" }))).toContain(
      "[::1]",
    );
    const everywhere = readServeOptions({
      hostname: "0.0.0.0",
      allowHost: ["docs.internal", "10.0.0.5"],
    });
    expect(allowedHosts(everywhere)).toEqual([
      "localhost",
      "127.0.0.1",
      "[::1]",
      "docs.internal",
      "10.0.0.5",
    ]);
  });

  it("takes repeated origins", () => {
    expect(
      readServeOptions({
        cors: ["http://localhost:5173", "https://docs.example"],
      }).origins,
    ).toEqual(["http://localhost:5173", "https://docs.example"]);
    expect(readServeOptions({ cors: "http://localhost:5173" }).origins).toEqual(
      ["http://localhost:5173"],
    );
  });

  it.each([
    [{ port: 70_000 }],
    [{ port: 1.5 }],
    [{ hostname: " " }],
    [{ cors: "*" }],
    [{ cors: "http://localhost:5173/" }],
    [{ cors: "http://localhost:5173/docs" }],
    [{ cors: "file:///etc" }],
    [{ allowHost: "a/b" }],
    [{ allowHost: "*" }],
    [{ allowHost: "*.example.com" }],
    [{ allowHost: "user@docs.internal" }],
    [{ allowHost: "docs.internal:5175" }],
  ])("refuses %j as misuse", (params) => {
    expect(() => readServeOptions(params)).toThrow(PragmaError);
    try {
      readServeOptions(params);
    } catch (error) {
      expect((error as PragmaError).code).toBe("INVALID_INPUT");
    }
  });
});

describe("serve — the policy on the listening thread", () => {
  const answered: ServeRequest[] = [];
  const execute: ServeExecute = async (request) => {
    answered.push(request);
    return {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: '{"data":{"__typename":"Query"}}',
    };
  };
  const handler = createServeHandler(execute, POLICY);

  it("passes a POST of JSON to the executor", async () => {
    const response = await handler(post("{ __typename }"));
    expect(response.status).toBe(200);
    expect(answered.at(-1)).toEqual({
      body: JSON.stringify({ query: "{ __typename }" }),
    });
  });

  it("refuses every request shape a page on another site can send without asking", async () => {
    const simple = [
      new Request(
        `http://127.0.0.1:5175${GRAPHQL_PATH}?query=${encodeURIComponent("{ __typename }")}`,
        { headers: { host: "127.0.0.1" } },
      ),
      post("{ __typename }", { "content-type": "text/plain" }),
      post("{ __typename }", {
        "content-type": "application/x-www-form-urlencoded",
      }),
      post("{ __typename }", { "content-type": "multipart/form-data" }),
      new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
        method: "POST",
        headers: { host: "127.0.0.1" },
        body: new Blob(['{"query":"{ __typename }"}']),
      }),
    ];
    const before = answered.length;
    for (const request of simple) {
      const response = await handler(request);
      expect([405, 415]).toContain(response.status);
    }
    expect(answered.length).toBe(before);
    const get = await handler(simple[0] as Request);
    expect(get.headers.get("allow")).toBe("POST, OPTIONS");
  });

  it("refuses a body that is not a GraphQL request, before the engine sees it", async () => {
    for (const body of [
      '{"query":12}',
      "[]",
      "null",
      "{",
      '{"query":"{ a }","variables":[]}',
      '{"query":"{ a }","operationName":3}',
    ]) {
      const response = await handler(post("", {}, body));
      expect(response.status).toBe(400);
      expect(JSON.stringify(await response.json())).not.toContain("TypeError");
    }
    expect(bodyProblem('{"query":"{ a }","variables":null}')).toBeUndefined();
  });

  it("answers at its one path", async () => {
    const elsewhere = await handler(
      new Request("http://127.0.0.1:5175/", { headers: { host: "127.0.0.1" } }),
    );
    expect(elsewhere.status).toBe(404);
  });

  it("lets a named origin read answers, matched exactly", async () => {
    const named = await handler(
      post("{ __typename }", { origin: "http://localhost:5173" }),
    );
    expect(named.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:5173",
    );
    expect(named.headers.get("vary")).toBe("Origin");
    for (const origin of ["http://localhost:5173/", "http://evil.example"]) {
      const other = await handler(post("{ __typename }", { origin }));
      expect(other.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("answers a preflight, private network included, for named origins only", async () => {
    const preflight = (origin: string) =>
      handler(
        new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
          method: "OPTIONS",
          headers: {
            host: "127.0.0.1",
            origin,
            "access-control-request-private-network": "true",
          },
        }),
      );
    const named = await preflight("http://localhost:5173");
    expect(named.status).toBe(204);
    expect(named.headers.get("access-control-allow-methods")).toBe(
      "POST, OPTIONS",
    );
    expect(named.headers.get("access-control-allow-private-network")).toBe(
      "true",
    );
    const other = await preflight("http://evil.example");
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
    expect(
      other.headers.get("access-control-allow-private-network"),
    ).toBeNull();
  });

  it("answers its allowed host names only", async () => {
    expect(
      (await handler(post("{ __typename }", { host: "attacker.example:5175" })))
        .status,
    ).toBe(421);
    const bound = createServeHandler(execute, {
      ...POLICY,
      hosts: allowedHosts(readServeOptions({ hostname: "127.0.0.2" })),
    });
    expect(
      (await bound(post("{ __typename }", { host: "127.0.0.2:5175" }))).status,
    ).toBe(200);
  });

  it("counts the time spent receiving a request against its limit", async () => {
    let given = -1;
    const timed = createServeHandler(async (_request, timeoutMs) => {
      given = timeoutMs;
      return { status: 200, headers: {}, body: "{}" };
    }, POLICY);
    await timed(post("{ __typename }"), Date.now() - 4_000);
    expect(given).toBeLessThanOrEqual(1_000);
  });

  it("answers an executor that throws with a generic error", async () => {
    const throwing = createServeHandler(async () => {
      throw new Error("/var/lib/store is gone");
    }, POLICY);
    const response = await throwing(post("{ __typename }"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("/var/lib");
  });
});

describe("serve — the executor, on the example catalogue", () => {
  let dir: string;
  let pack: OpenedPack;
  let execute: ReturnType<typeof createExecutor>;

  beforeAll(async () => {
    ({ dir } = await builtProject(CATALOGUE));
    pack = await openPack(dir);
    execute = createExecutor(pack.schema, pack.context);
  }, 60_000);

  it("answers as a store made straight from the catalogue's files does", async () => {
    const store = await createStore({
      engine: await loadEngine(),
      sources: [
        ...readSources({
          patterns: ["definitions/*.ttl"],
          cwd: CATALOGUE,
          graph: DEFINITIONS_GRAPH,
        }),
        ...readSources({ patterns: ["data/*.ttl"], cwd: CATALOGUE }),
      ],
      prefixes: { ...readManifest(dir)?.prefixes },
    });
    const compiled = await compile(store, { validationReport: false });
    const direct = createExecutor(compiled.schema, () =>
      compiled.createContext(store),
    );
    // A load gives every blank node a new label, so the quads are compared
    // with the labels taken out.
    const readLines = (nquads: string) =>
      nquads
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => line.replace(/_:[0-9a-z]+/gi, "_:b"))
        .sort();
    const query = served(`{
      products(first: 50) { edges { node { uri name sku releaseDate } } }
      reviews(first: 50) { edges { node { uri } } }
      ontologyClass(uri: "schema:Product") { uri instanceCount }
    }`);

    const fromPack = await execute(query);

    expect(JSON.parse(fromPack.body).errors).toBeUndefined();
    expect(JSON.parse(fromPack.body).data.products.edges).toHaveLength(15);
    expect(fromPack.body).toBe((await direct(query)).body);
    expect(readLines(pack.store.serialize())).toEqual(
      readLines(store.serialize()),
    );
    expect(readLines(readFileSync(join(dir, DATA_FILE), "utf-8"))).toEqual(
      readLines(store.serialize()),
    );
  });

  it.each([
    ["no longer matches", false],
    ["matches", true],
  ])(
    "refuses a pack whose dump is not n-quads and %s its checksum, and discards the dump, so the next build replaces it",
    async (_, matching) => {
      const root = pkg({
        "definitions/broken.ttl":
          "<https://example.com/Broken> a <http://www.w3.org/2002/07/owl#Class> .",
      });
      const broken = await builtProject(root);
      if (matching) writePackData(broken.dir, "NOT VALID NQUADS <<<>>>");
      else
        writeFileSync(join(broken.dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");
      // The size gate cannot tell a ruined dump from a good one.
      expect(packIsComplete(broken.dir)).toBe(true);

      await expect(openPack(broken.dir)).rejects.toThrow(/corrupt data cache/);

      expect(existsSync(join(broken.dir, DATA_FILE))).toBe(false);
      expect(existsSync(join(broken.dir, DATA_FILE_SHA256))).toBe(false);
      expect(packIsComplete(broken.dir)).toBe(false);

      const rebuilt = await builtProject(root);
      expect(rebuilt.dir).toBe(broken.dir);
      const opened = await openPack(rebuilt.dir);
      const answer = await createExecutor(
        opened.schema,
        opened.context,
      )(served('{ ontologyClass(uri: "https://example.com/Broken") { uri } }'));
      expect(JSON.parse(answer.body).errors).toBeUndefined();
      expect(JSON.parse(answer.body).data.ontologyClass).not.toBeNull();
    },
    60_000,
  );

  it("refuses a pack whose dump holds fewer triples than were built, and discards the dump", async () => {
    const truncated = await builtProject(
      pkg({
        "definitions/truncated.ttl":
          "<https://example.com/Truncated> a <http://www.w3.org/2002/07/owl#Class> .\n<https://example.com/Other> a <http://www.w3.org/2002/07/owl#Class> .",
      }),
    );
    const dataPath = join(truncated.dir, DATA_FILE);
    const lines = readFileSync(dataPath, "utf-8")
      .split("\n")
      .filter((line) => line !== "");
    writeFileSync(dataPath, `${lines.slice(0, -1).join("\n")}\n`);

    await expect(openPack(truncated.dir)).rejects.toThrow(
      `expected at least ${lines.length} triples, loaded ${lines.length - 1}`,
    );

    expect(existsSync(dataPath)).toBe(false);
    expect(packIsComplete(truncated.dir)).toBe(false);
  }, 60_000);

  it("refuses a pack of an earlier extraction format, naming both formats", async () => {
    const older = copyPackAsOlderFormat(dir);

    await expect(openPack(older.dir)).rejects.toThrow(
      new RegExp(`version ${OLDER_FORMAT} .*expected ${ARTIFACT_VERSION}\\b`),
    );
  });

  it("serves a schema that satisfies the contract, every field answering", async () => {
    const answer = await conformanceOf(execute)(getIntrospectionQuery());
    const sdl = printSchema(buildClientSchema(answer.data as never));
    expect(satisfiesContract(sdl).violations).toEqual([]);
    const fields = await checkContractFields(conformanceOf(execute), {
      node: "https://example.com/catalogue/product/arnvale-kettle-1l-steel",
      prefix: "schema",
      ontologyClass: "schema:Product",
      ontologyProperty: "https://schema.org/sku",
      field: "sku",
      search: "Arnvale",
    });
    expect(fields).toEqual([]);
  });

  it("answers the slots the catalogue's rules name", async () => {
    const answer = await conformanceOf(execute)(
      `{ node(id: "https://example.com/catalogue/offer/arnvale-kettle-1l-steel-ostwick") {
          _meta { slots { label category location { value } parent { node { uri } } status { node { uri } } } } } }`,
    );
    expect(answer.data).toEqual({
      node: {
        _meta: {
          slots: {
            label: "Arnvale Kettle 1 L, Brushed Steel, from Ostwick Trading",
            category: "Offer",
            location: { value: "GB" },
            parent: {
              node: {
                uri: "https://example.com/catalogue/product/arnvale-kettle-1l-steel",
              },
            },
            status: { node: { uri: "https://schema.org/Discontinued" } },
          },
        },
      },
    });
  });

  it("leaves the validation report out: check is where it is read", async () => {
    const response = await execute(served("{ validation { violationFree } }"));
    expect(response.status).toBe(400);
    expect(response.body).toContain("validation");
  });

  it("refuses mutations and subscriptions", async () => {
    for (const operation of ["mutation { x }", "subscription { x }"]) {
      const response = await execute(served(operation));
      expect(response.status).toBe(400);
      expect(response.body).toContain("This server answers queries only");
    }
  });

  it("refuses fan-out fragment chains at once, cyclic or not", async () => {
    const ring = Array.from(
      { length: 9 },
      (_, i) =>
        `fragment F${i} on Query { ${`...F${(i + 1) % 9} `.repeat(10)}}`,
    ).join(" ");
    const chain = Array.from(
      { length: 8 },
      (_, i) =>
        `fragment F${i} on Query { ${i === 7 ? "ontologies { prefix }" : `...F${i + 1} `.repeat(10)}}`,
    ).join(" ");
    for (const document of [
      `query { ...F0 } ${ring}`,
      `query { ...F0 } ${chain}`,
    ]) {
      const started = performance.now();
      const response = await execute(served(document));
      expect(response.status).toBe(400);
      expect(performance.now() - started).toBeLessThan(1_000);
    }
  });

  it("refuses more fields than the limit, and a query nested past the depth limit", async () => {
    const aliases = Array.from(
      { length: MAX_FIELDS + 1 },
      (_, i) => `a${i}: __typename`,
    ).join(" ");
    expect((await execute(served(`{ ${aliases} }`))).body).toContain(
      `more than ${MAX_FIELDS} fields`,
    );
    const deep = `{ ontologyClass(uri: "schema:Product") { ${"subclasses { edges { node { ".repeat(8)}uri${" } } }".repeat(8)} } }`;
    expect((await execute(served(deep))).body).toContain("maximum depth");
  });

  it("answers a request past its value budget with one error, and keeps answering", async () => {
    const schema = buildSchema(
      "type Query { items: [Item!]! } type Item { name: String }",
    );
    const items = schema.getQueryType()?.getFields().items as {
      resolve?: () => unknown;
    };
    items.resolve = () =>
      Array.from({ length: 20 }, (_, i) => ({ name: `item ${i}` }));
    const tight = createExecutor(schema, () => ({}) as never, {
      maxResolvedValues: 10,
    });
    const answer = await tight(served("{ items { name } }"));
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body)).toEqual({
      errors: [
        { message: "The query resolves more than 10 values; ask for fewer." },
      ],
    });
    expect((await tight(served("{ __typename }"))).status).toBe(200);
  });

  it("replaces an answer larger than the limit with an error", async () => {
    const small = createExecutor(pack.schema, pack.context, {
      maxResponseBytes: 64,
    });
    const answer = await small(served("{ ontologies { prefix namespace } }"));
    expect(answer.status).toBe(400);
    expect(answer.body).toContain("larger than 64 bytes");
  });

  it("masks an internal error: no message, no stack, no path", async () => {
    const schema = buildSchema("type Query { boom: String }");
    const boom = schema.getQueryType()?.getFields().boom as {
      resolve?: () => unknown;
    };
    boom.resolve = () => {
      throw new Error("ENOENT: /home/someone/secret/path.ttl");
    };
    const masked = createExecutor(schema, () => ({}) as never);
    const body = (await masked(served("{ boom }"))).body;
    expect(body).toContain("Internal server error");
    expect(body).not.toContain("secret");
  });
});

describe("serve — the conformance corpus", () => {
  it("answers every slot of every corpus node as the contract expects", async () => {
    const { dir } = await builtProject(
      pkg({ "definitions/corpus.ttl": corpusToTurtle(CONFORMANCE_CORPUS) }),
    );
    const pack = await openPack(dir);
    const execute = createExecutor(pack.schema, pack.context);
    expect(await checkCorpusSlots(conformanceOf(execute))).toEqual([]);
  }, 60_000);
});

describe("serve — the worker pool", () => {
  let dir: string;
  beforeAll(async () => {
    ({ dir } = await builtProject(CATALOGUE));
  }, 60_000);

  it("answers from a worker, and stops a worker past the deadline", async () => {
    const pool = createWorkerPool({
      workerUrl: BUILT_WORKER,
      dir,
      size: 1,
      memoryMb: 512,
      maxQueued: 4,
      timeLimitMs: 10_000,
      minRunMs: 0,
    });
    try {
      await pool.ready;
      const ok = await pool.run(served("{ ontologies { prefix } }"), 5_000);
      expect(JSON.parse(ok.body)).toEqual({
        data: { ontologies: [{ prefix: "schema" }] },
      });
      // Introspection takes milliseconds; a 1 ms limit is past before it ends.
      const late = await pool.run(served(getIntrospectionQuery()), 1);
      expect(late.status).toBe(503);
      expect(late.body).toContain("did not finish within the 10 s limit");
      // A fresh worker took the stopped one's place.
      const again = await pool.run(served("{ ontologies { prefix } }"), 10_000);
      expect(again.status).toBe(200);
    } finally {
      await pool.close();
    }
  }, 60_000);

  it("answers a request that arrived too late without a worker, so slow bodies cause no restart", async () => {
    const lines: string[] = [];
    const pool = createWorkerPool({
      workerUrl: BUILT_WORKER,
      dir,
      size: 1,
      memoryMb: 512,
      maxQueued: 64,
      timeLimitMs: 10_000,
      log: (line) => lines.push(line),
    });
    try {
      await pool.ready;
      const late = await Promise.all(
        Array.from({ length: 20 }, () =>
          pool.run(served("{ ontologies { prefix } }"), 100),
        ),
      );
      expect(late.every((answer) => answer.status === 503)).toBe(true);
      expect(late[0]?.body).toContain("took most of the 10 s limit to arrive");
      const started = performance.now();
      const small = await pool.run(served("{ __typename }"), 10_000);
      expect(small.status).toBe(200);
      expect(performance.now() - started).toBeLessThan(500);
      expect(lines).toEqual([]);
    } finally {
      await pool.close();
    }
  }, 60_000);

  it("keeps its workers through over-budget queries, so others are not slowed", async () => {
    const pool = createWorkerPool({
      workerUrl: BUILT_WORKER,
      dir,
      size: 2,
      memoryMb: 512,
      maxQueued: 64,
      timeLimitMs: 10_000,
      limits: { maxResolvedValues: 50 },
    });
    try {
      await pool.ready;
      const big = served(
        "{ ontologies { classes(first: 100) { edges { node { uri properties(first: 100) { edges { node { name } } } } } } } }",
      );
      const flood = Array.from({ length: 30 }, () => pool.run(big, 10_000));
      const started = performance.now();
      const small = await pool.run(served("{ __typename }"), 10_000);
      const waited = performance.now() - started;
      const answers = await Promise.all(flood);
      expect(small.status).toBe(200);
      expect(waited).toBeLessThan(2_000);
      expect(answers.every((answer) => answer.status === 400)).toBe(true);
      expect(answers[0]?.body).toContain("resolves more than 50 values");
    } finally {
      await pool.close();
    }
  }, 60_000);

  it("answers a generic error for a pack it cannot open, and logs why", async () => {
    const lines: string[] = [];
    const empty = temp("empty-pack");
    const broken = createWorkerPool({
      workerUrl: BUILT_WORKER,
      dir: empty,
      size: 1,
      memoryMb: 256,
      maxQueued: 4,
      log: (line) => lines.push(line),
      timeLimitMs: 10_000,
      restarts: { firstBackoffMs: 10 },
    });
    await expect(broken.ready).rejects.toThrow(/incomplete/);
    const refused = await broken.run(served("{ __typename }"), 1_000);
    expect(refused.status).toBe(503);
    expect(refused.body).toBe(
      JSON.stringify({ errors: [{ message: "The store cannot be opened." }] }),
    );
    expect(lines.join("\n")).toContain(empty);
    await broken.close();
    const stopped = await broken.run(served("{ __typename }"), 1_000);
    expect(stopped.body).toContain("stopping");
  }, 60_000);
});

describe("serve — over a socket", () => {
  it("bounds the request body, and stops listening when closed", async () => {
    const server = await listen(
      async (request) => new Response(await request.text()),
      {
        hostname: "127.0.0.1",
        port: 0,
        maxBodyBytes: 16,
        requestTimeoutMs: 5_000,
        headersTimeoutMs: 2_000,
        keepAliveTimeoutMs: 1_000,
        maxConnections: 8,
      },
    );
    const url = `http://127.0.0.1:${server.port}${GRAPHQL_PATH}`;
    const small = await fetch(url, { method: "POST", body: "hello" });
    expect(await small.text()).toBe("hello");
    const large = await fetch(url, { method: "POST", body: "x".repeat(64) });
    expect(large.status).toBe(413);
    await server.close();
    await expect(fetch(url)).rejects.toThrow();
  });

  it("closes idle connections at the cap, so a real request still gets in", async () => {
    const server = await listen(async () => new Response("answered"), {
      hostname: "127.0.0.1",
      port: 0,
      maxBodyBytes: 16,
      requestTimeoutMs: 5_000,
      headersTimeoutMs: 2_000,
      keepAliveTimeoutMs: 1_000,
      maxConnections: 8,
    });
    const idle = await Promise.all(
      Array.from(
        { length: 8 },
        () =>
          new Promise<Socket>((resolve) => {
            const socket = connect(server.port, "127.0.0.1", () =>
              resolve(socket),
            );
            socket.on("error", () => undefined);
          }),
      ),
    );
    try {
      const started = performance.now();
      const response = await fetch(`http://127.0.0.1:${server.port}/`);
      expect(await response.text()).toBe("answered");
      expect(performance.now() - started).toBeLessThan(1_000);
    } finally {
      for (const socket of idle) socket.destroy();
      await server.close();
    }
  });

  it("closes connections whose bodies trickle, so a real request still gets in", async () => {
    const server = await listen(async () => new Response("answered"), {
      hostname: "127.0.0.1",
      port: 0,
      maxBodyBytes: 1_024,
      requestTimeoutMs: 10_000,
      headersTimeoutMs: 5_000,
      keepAliveTimeoutMs: 5_000,
      maxConnections: 64,
    });
    const slow = await Promise.all(
      Array.from(
        { length: 66 },
        () =>
          new Promise<Socket>((resolve) => {
            const socket = connect(server.port, "127.0.0.1", () => {
              socket.write(
                "POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\nx",
              );
              resolve(socket);
            });
            socket.on("error", () => undefined);
          }),
      ),
    );
    try {
      const started = performance.now();
      const response = await fetch(`http://127.0.0.1:${server.port}/`, {
        method: "POST",
        body: "a real body",
      });
      expect(await response.text()).toBe("answered");
      expect(performance.now() - started).toBeLessThan(1_000);
    } finally {
      for (const socket of slow) socket.destroy();
      await server.close();
    }
  });

  it("answers a body that stalls past its grace with 408, and accepts a steady one", async () => {
    const server = await listen(
      async (request) => new Response(await request.text()),
      {
        hostname: "127.0.0.1",
        port: 0,
        maxBodyBytes: 4_096,
        requestTimeoutMs: 10_000,
        headersTimeoutMs: 5_000,
        keepAliveTimeoutMs: 5_000,
        maxConnections: 8,
      },
    );
    try {
      const stalled = await new Promise<string>((resolve) => {
        const socket = connect(server.port, "127.0.0.1", () => {
          socket.write(
            "POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100\r\n\r\nx",
          );
        });
        let text = "";
        socket.on("data", (chunk: Buffer) => {
          text += chunk.toString();
        });
        socket.on("close", () => resolve(text));
        socket.on("error", () => undefined);
      });
      expect(stalled).toContain("408");
      // 300 bytes a second for 3 s: past the grace, above the minimum rate.
      const steady = new ReadableStream<Uint8Array>({
        async start(controller) {
          for (let i = 0; i < 30; i++) {
            controller.enqueue(new TextEncoder().encode("x".repeat(30)));
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          controller.close();
        },
      });
      const answer = await fetch(`http://127.0.0.1:${server.port}/`, {
        method: "POST",
        body: steady,
        duplex: "half",
      } as RequestInit);
      expect((await answer.text()).length).toBe(900);
    } finally {
      await server.close();
    }
  }, 30_000);

  it("prints one ready line, answers, serves a rebuilt store, and exits 0 on SIGTERM", async () => {
    const root = temp("catalogue");
    for (const entry of ["prism.json", "definitions", "data", "skills"]) {
      cpSync(join(CATALOGUE, entry), join(root, entry), { recursive: true });
    }
    const { cwd } = await builtProject(root);
    const child = spawn("bun", [ENTRY, "serve", "--port", "0"], {
      cwd,
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const ready = new Promise<string>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
        const match = /graph ready at (\S+)/.exec(stdout);
        if (match?.[1]) resolve(match[1]);
      });
      child.once("exit", (code) =>
        reject(new Error(`exited ${code}: ${stderr}`)),
      );
    });
    const url = await ready;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/graphql$/);
    const ask = async (
      query: string,
    ): Promise<{
      data?: {
        ontologies?: Array<{ prefix: string }>;
        node?: { uri?: string } | null;
      };
    }> =>
      (await (
        await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query }),
        })
      ).json()) as {
        data?: {
          ontologies?: Array<{ prefix: string }>;
          node?: { uri?: string } | null;
        };
      };
    expect(await ask("{ ontologies { prefix } }")).toEqual({
      data: { ontologies: [{ prefix: "schema" }] },
    });

    // Rebuild the store with one more brand: the server picks it up.
    writeFileSync(
      join(root, "data", "more.ttl"),
      `@prefix schema: <https://schema.org/> .
<https://example.com/catalogue/brand/extra> a schema:Brand ; schema:name "Extra"@en ; schema:description "One more."@en .\n`,
    );
    await runTask(await buildUpdateTask(bootRuntime(TEST_FLAGS, cwd)));
    const brand =
      '{ node(id: "https://example.com/catalogue/brand/extra") { uri } }';
    await expect
      .poll(async () => (await ask(brand)).data?.node?.uri, {
        timeout: 20_000,
        interval: 500,
      })
      .toBe("https://example.com/catalogue/brand/extra");
    expect(stderr).toContain("serving the rebuilt store");

    const exit = new Promise<number | null>((resolve) =>
      child.once("close", (code) => resolve(code)),
    );
    child.kill("SIGTERM");
    expect(await exit).toBe(0);
    expect(stdout.trim().split("\n")).toHaveLength(1);
  }, 90_000);

  it("warns when it listens beyond this machine", async () => {
    const { cwd } = await builtProject(CATALOGUE);
    const child = spawn(
      "bun",
      [
        ENTRY,
        "serve",
        "--port",
        "0",
        "--hostname",
        "0.0.0.0",
        "--allow-host",
        "docs.internal",
      ],
      { cwd, env: { ...process.env, NO_COLOR: "1" } },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    await new Promise<void>((resolve) => {
      child.stdout.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("graph ready at")) resolve();
      });
    });
    const exit = new Promise<number | null>((resolve) =>
      child.once("close", (code) => resolve(code)),
    );
    child.kill("SIGINT");
    expect(await exit).toBe(0);
    expect(stderr).toMatch(/warning: listening on 0\.0\.0\.0.*docs\.internal/);
  }, 60_000);

  it("exits 3 with the build recovery when the pack's data is ruined, and serves after that build", async () => {
    const root = pkg({
      "definitions/ruined.ttl":
        "<https://example.com/Ruined> a <http://www.w3.org/2002/07/owl#Class> .",
    });
    const { cwd, dir } = await builtProject(root);
    writeFileSync(join(dir, DATA_FILE), "NOT VALID NQUADS <<<>>>");

    const result = runCli(["serve", "--port", "0"], { cwd });

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("corrupt data cache");
    expect(result.stderr).toContain("sources update");
    // The recovery it names works: the build writes the data again.
    const rebuilt = await builtProject(root);
    expect(rebuilt.dir).toBe(dir);
    await expect(openPack(dir)).resolves.toBeDefined();
  }, 60_000);

  it("exits 3 with the build recovery when the store is not built", () => {
    const cwd = temp("cold");
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      `export default ${JSON.stringify({ packs: [{ name: "c", source: `file://${CATALOGUE}` }] })};\n`,
    );
    const result = runCli(["serve", "--port", "0"], { cwd });
    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("sources update");
  });
});
