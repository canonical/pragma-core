/**
 * `serve` — the flags, the handler's policy, the hostile cases, the contract
 * through the handler (on the example catalogue and on the contract's
 * conformance corpus), and the process: the ready line, a query over a real
 * socket, and a clean stop on a signal.
 */

import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONFORMANCE_CORPUS,
  type ConformanceExecute,
  checkContractFields,
  checkCorpusSlots,
  satisfiesContract,
} from "@canonical/prism-contract";
import { runTask } from "@canonical/task/node";
import {
  buildClientSchema,
  buildSchema,
  type GraphQLSchema,
  getIntrospectionQuery,
  printSchema,
} from "graphql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import { PragmaError } from "../../kernel/error/index.js";
import { bootRuntime } from "../../kernel/runtime/boot.js";
import type { StoreSession } from "../../kernel/runtime/index.js";
import { corpusToTurtle } from "../../testing/helpers/corpusTurtle.js";
import { TEST_FLAGS } from "../../testing/helpers/projectCli.js";
import { runCli } from "../../testing/helpers/runCli.js";
import { buildUpdateTask } from "../sources/runUpdate.js";
import { GRAPHQL_PATH, LOOPBACK_HOSTS, MAX_FIELDS } from "./constants.js";
import { createServeHandler } from "./createServeHandler.js";
import { listen } from "./listen.js";
import { readServeOptions, runServe } from "./runServe.js";
import type { ServePolicy } from "./types.js";

const CATALOGUE = dirname(
  createRequire(import.meta.url).resolve(
    "@canonical/catalogue-example/package.json",
  ),
);

const ENTRY = fileURLToPath(new URL("../../testing/entry.ts", import.meta.url));

const POLICY: ServePolicy = {
  path: GRAPHQL_PATH,
  origins: ["http://localhost:5173"],
  hosts: LOOPBACK_HOSTS,
  timeoutMs: 5_000,
};

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A project whose only package holds `files`, with its store built. */
async function builtProject(
  files: Readonly<Record<string, string>> | string,
): Promise<{ cwd: string; session: StoreSession }> {
  const cwd = mkdtempSync(join(tmpdir(), "serve-project-"));
  temps.push(cwd);
  let root: string;
  if (typeof files === "string") {
    root = files;
  } else {
    root = mkdtempSync(join(tmpdir(), "serve-package-"));
    temps.push(root);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  }
  writeFileSync(
    join(cwd, PROJECT_CONFIG_FILENAME),
    `export default ${JSON.stringify({ packs: [{ name: "fixture", source: `file://${root}` }] })};\n`,
  );
  const runtime = bootRuntime(TEST_FLAGS, cwd);
  await runTask(await buildUpdateTask(runtime));
  return { cwd, session: await bootRuntime(TEST_FLAGS, cwd).store.get() };
}

/** The catalogue without its shapes (see `check.test.ts` for why). */
function catalogueWithoutShapes(): string {
  const root = mkdtempSync(join(tmpdir(), "serve-catalogue-"));
  temps.push(root);
  for (const entry of ["prism.json", "definitions", "data", "skills"]) {
    cpSync(join(CATALOGUE, entry), join(root, entry), { recursive: true });
  }
  rmSync(join(root, "definitions", "shapes.ttl"));
  return root;
}

/** A POST to the handler, as a browser on `origin` would send it. */
function post(
  query: string,
  headers: Record<string, string> = {},
  variables?: Record<string, unknown>,
): Request {
  return new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "127.0.0.1:5175",
      ...headers,
    },
    body: JSON.stringify({ query, variables }),
  });
}

/** Reach a handler as the contract's conformance tools do. */
const executorOf =
  (handler: (request: Request) => Promise<Response>): ConformanceExecute =>
  async (query, variables) =>
    (
      await handler(post(query, {}, variables ? { ...variables } : undefined))
    ).json();

/** The schema a handler serves, read back through introspection. */
async function servedSdl(
  handler: (request: Request) => Promise<Response>,
): Promise<string> {
  const answer = await executorOf(handler)(getIntrospectionQuery());
  return printSchema(buildClientSchema(answer.data as never));
}

describe("serve — flags", () => {
  it("listens on 127.0.0.1, port 5175, with no other origin, by default", () => {
    expect(readServeOptions({})).toEqual({
      hostname: "127.0.0.1",
      port: 5175,
      origins: [],
    });
  });

  it("takes a hostname, a port and repeated origins", () => {
    expect(
      readServeOptions({
        hostname: "0.0.0.0",
        port: 0,
        cors: ["http://localhost:5173", "https://docs.example"],
      }),
    ).toEqual({
      hostname: "0.0.0.0",
      port: 0,
      origins: ["http://localhost:5173", "https://docs.example"],
    });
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
  ])("refuses %j as misuse", (params) => {
    expect(() => readServeOptions(params)).toThrow(PragmaError);
    try {
      readServeOptions(params);
    } catch (error) {
      expect((error as PragmaError).code).toBe("INVALID_INPUT");
    }
  });
});

describe("serve — the handler", () => {
  let session: StoreSession;
  let handler: (request: Request) => Promise<Response>;

  beforeAll(async () => {
    ({ session } = await builtProject(catalogueWithoutShapes()));
    handler = createServeHandler(
      session.schema,
      () => session.createContext(session.store),
      POLICY,
    );
  }, 60_000);

  afterAll(() => session.store.dispose());

  it("answers a query on POST and on GET", async () => {
    const posted = await handler(post("{ ontologies { prefix } }"));
    expect(posted.status).toBe(200);
    expect(await posted.json()).toEqual({
      data: { ontologies: [{ prefix: "schema" }] },
    });
    const got = await handler(
      new Request(
        `http://localhost:5175${GRAPHQL_PATH}?query=${encodeURIComponent("{ __typename }")}`,
        { headers: { host: "localhost:5175" } },
      ),
    );
    expect(await got.json()).toEqual({ data: { __typename: "Query" } });
  });

  it("serves a schema that satisfies the contract, every field answering", async () => {
    expect(satisfiesContract(await servedSdl(handler)).violations).toEqual([]);
    const fields = await checkContractFields(executorOf(handler), {
      node: "https://example.com/catalogue/product/arnvale-kettle-1l-steel",
      prefix: "schema",
      ontologyClass: "schema:Product",
      ontologyProperty: "https://schema.org/sku",
      field: "sku",
    });
    expect(fields).toEqual([]);
  });

  it("answers the slots the catalogue's rules name", async () => {
    const answer = await executorOf(handler)(
      `{ node(id: "https://example.com/catalogue/offer/arnvale-kettle-1l-steel-wexmoor") {
          _meta { slots { label category location { node { uri } } status { node { uri } } } } } }`,
    );
    expect(answer.data).toEqual({
      node: {
        _meta: {
          slots: {
            label: "Arnvale Kettle 1.0 L, Brushed Steel, from Wexmoor Trading",
            category: "Offer",
            location: {
              node: {
                uri: "https://example.com/catalogue/organization/wexmoor-trading",
              },
            },
            status: { node: { uri: "https://schema.org/Discontinued" } },
          },
        },
      },
    });
  });

  it("refuses mutations and subscriptions, on POST and on GET", async () => {
    for (const operation of ["mutation { x }", "subscription { x }"]) {
      const response = await handler(post(operation));
      expect(response.status).toBe(400);
      expect(JSON.stringify(await response.json())).toContain(
        "This server answers queries only",
      );
    }
    const got = await handler(
      new Request(
        `http://127.0.0.1:5175${GRAPHQL_PATH}?query=${encodeURIComponent("mutation { x }")}`,
        { headers: { host: "127.0.0.1:5175" } },
      ),
    );
    expect(got.status).toBe(400);
  });

  it("refuses an operation selecting more fields than the limit, fragments counted", async () => {
    const aliases = Array.from(
      { length: MAX_FIELDS / 2 + 1 },
      (_, i) => `a${i}: __typename`,
    ).join(" ");
    const response = await handler(
      post(`{ ...F ...F } fragment F on Query { ${aliases} }`),
    );
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(
      `more than ${MAX_FIELDS} fields`,
    );
    const cyclic = await handler(
      post("{ ...A } fragment A on Query { __typename ...A }"),
    );
    expect(cyclic.status).toBe(400);
  });

  it("refuses a query nested past the engine's depth limit", async () => {
    const deep = `{ ontologyClass(uri: "schema:Product") { ${"subclasses { ".repeat(25)}uri${" }".repeat(25)} } }`;
    const response = await handler(post(deep));
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain("maximum depth");
  });

  it("answers at its one path, with GET and POST only", async () => {
    const elsewhere = await handler(
      new Request("http://127.0.0.1:5175/", { headers: { host: "127.0.0.1" } }),
    );
    expect(elsewhere.status).toBe(404);
    const put = await handler(
      new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
        method: "PUT",
        headers: { host: "127.0.0.1" },
      }),
    );
    expect(put.status).toBe(405);
    expect(put.headers.get("allow")).toBe("GET, POST, OPTIONS");
  });

  it("serves no query explorer on GET", async () => {
    const response = await handler(
      new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
        headers: { host: "127.0.0.1", accept: "text/html" },
      }),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe("application/json");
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
    const preflight = await handler(
      new Request(`http://127.0.0.1:5175${GRAPHQL_PATH}`, {
        method: "OPTIONS",
        headers: { host: "127.0.0.1", origin: "http://localhost:5173" },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods")).toBe(
      "GET, POST, OPTIONS",
    );
  });

  it("answers its own host names only, when it listens on loopback", async () => {
    const rebound = await handler(
      post("{ __typename }", { host: "attacker.example:5175" }),
    );
    expect(rebound.status).toBe(421);
    const anyHost = createServeHandler(
      session.schema,
      () => session.createContext(session.store),
      { ...POLICY, hosts: undefined },
    );
    const answered = await anyHost(
      post("{ __typename }", { host: "docs.internal:5175" }),
    );
    expect(answered.status).toBe(200);
  });
});

describe("serve — errors and time", () => {
  /** A schema with one field that throws and one that is slow. */
  function hostileSchema(): GraphQLSchema {
    const schema = buildSchema(
      "type Query { boom: String slow: String ok: String }",
    );
    const fields = schema.getQueryType()?.getFields() ?? {};
    (fields.boom as { resolve?: () => unknown }).resolve = () => {
      throw new Error("ENOENT: /home/someone/secret/path.ttl");
    };
    (fields.slow as { resolve?: () => unknown }).resolve = () =>
      new Promise((resolve) => setTimeout(() => resolve("late"), 300));
    (fields.ok as { resolve?: () => unknown }).resolve = () => "fine";
    return schema;
  }

  const handler = createServeHandler(hostileSchema(), () => ({}) as never, {
    ...POLICY,
    timeoutMs: 50,
  });

  it("masks an internal error: no message, no stack, no path", async () => {
    const body = JSON.stringify(await (await handler(post("{ boom }"))).json());
    expect(body).toContain("Internal server error");
    expect(body).not.toContain("secret");
    expect(body).not.toContain("stack");
  });

  it("answers a query past its deadline with an error, and keeps serving", async () => {
    const late = await handler(post("{ slow }"));
    expect(late.status).toBe(503);
    expect((await handler(post("{ ok }"))).status).toBe(200);
  });

  it("answers a handler that throws with a generic error", async () => {
    const throwing = createServeHandler(
      hostileSchema(),
      () => {
        throw new Error("/var/lib/store is gone");
      },
      POLICY,
    );
    const response = await throwing(post("{ ok }"));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("/var/lib");
  });
});

describe("serve — the conformance corpus", () => {
  it("answers every slot of every corpus node as the contract expects", async () => {
    const { session } = await builtProject({
      "definitions/corpus.ttl": corpusToTurtle(CONFORMANCE_CORPUS),
    });
    const handler = createServeHandler(
      session.schema,
      () => session.createContext(session.store),
      POLICY,
    );
    expect(await checkCorpusSlots(executorOf(handler))).toEqual([]);
    session.store.dispose();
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

  it("refuses a port that is taken", async () => {
    const first = await listen(async () => new Response(""), {
      hostname: "127.0.0.1",
      port: 0,
      maxBodyBytes: 16,
    });
    await expect(
      listen(async () => new Response(""), {
        hostname: "127.0.0.1",
        port: first.port,
        maxBodyBytes: 16,
      }),
    ).rejects.toMatchObject({ code: "EADDRINUSE" });
    await first.close();
  });

  it("prints one ready line, answers, and exits 0 on SIGTERM", async () => {
    const { cwd } = await builtProject(catalogueWithoutShapes());
    const child = spawn("bun", [ENTRY, "serve", "--port", "0"], {
      cwd,
      env: { ...process.env, NO_COLOR: "1" },
    });
    let stdout = "";
    const ready = new Promise<string>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
        const match = /graph ready at (\S+)/.exec(stdout);
        if (match?.[1]) resolve(match[1]);
      });
      child.once("exit", (code) => reject(new Error(`exited ${code}`)));
    });
    const url = await ready;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/graphql$/);
    const answer = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "{ ontologies { prefix } }" }),
    });
    expect(await answer.json()).toEqual({
      data: { ontologies: [{ prefix: "schema" }] },
    });
    const exit = new Promise<number | null>((resolve) =>
      child.once("exit", (code) => resolve(code)),
    );
    child.kill("SIGTERM");
    expect(await exit).toBe(0);
    expect(stdout.trim().split("\n")).toHaveLength(1);
  }, 60_000);

  it("exits 3 with the build recovery when the store is not built", () => {
    const cwd = mkdtempSync(join(tmpdir(), "serve-cold-"));
    temps.push(cwd);
    writeFileSync(
      join(cwd, PROJECT_CONFIG_FILENAME),
      `export default ${JSON.stringify({ packs: [{ name: "c", source: `file://${CATALOGUE}` }] })};\n`,
    );
    const result = runCli(["serve", "--port", "0"], { cwd });
    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("sources update");
  });
});

describe("serve — the run body", () => {
  it("prints the ready line, serves, and stops on a signal", async () => {
    const { cwd } = await builtProject(catalogueWithoutShapes());
    const runtime = bootRuntime({ ...TEST_FLAGS, format: "json" }, cwd);
    const lines: string[] = [];
    const write = vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk: string | Uint8Array) => {
        lines.push(String(chunk));
        return true;
      });
    try {
      const running = runServe({ port: 0 }, runtime);
      await vi.waitFor(() => expect(lines).toHaveLength(1));
      const ready = JSON.parse(lines[0] ?? "");
      expect(ready).toMatchObject({ ok: true, data: { state: "ready" } });
      const answer = await fetch(ready.data.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "{ __typename }" }),
      });
      expect(await answer.json()).toEqual({ data: { __typename: "Query" } });
      process.emit("SIGTERM", "SIGTERM");
      expect(await running).toEqual({ url: ready.data.url, state: "stopped" });
    } finally {
      write.mockRestore();
      (await runtime.store.get()).store.dispose();
    }
  }, 60_000);

  it("names a port that is taken, with a recovery", async () => {
    const taken = await listen(async () => new Response(""), {
      hostname: "127.0.0.1",
      port: 0,
      maxBodyBytes: 16,
    });
    const { cwd } = await builtProject(catalogueWithoutShapes());
    const runtime = bootRuntime(TEST_FLAGS, cwd);
    await expect(runServe({ port: taken.port }, runtime)).rejects.toMatchObject(
      { code: "UNSUPPORTED" },
    );
    await taken.close();
    (await runtime.store.get()).store.dispose();
  }, 60_000);
});
