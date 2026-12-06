/**
 * The `serve` run body: check the flags, start the worker threads on the
 * project's pack, listen, and serve until a signal arrives.
 *
 * The pack is the one every read answers from (the project's built pack, or
 * the distribution's snapshot). Queries run in worker threads
 * (`createWorkerPool`), so the listening thread only applies the policy
 * (`createServeHandler`) and moves bytes. When `sources update` points the
 * project at a new pack, the workers are replaced and the new pack is
 * served. It prints one line once it listens (and, when it listens beyond
 * this machine, one warning line on stderr), and nothing per request.
 * Lazily imported by `serve.verb.ts`, so neither the engine nor
 * `node:http` lands on the help or completion path.
 */

import { unwatchFile, watchFile } from "node:fs";
import { BIN_NAME } from "../../constants.js";
import { PragmaError } from "../../kernel/error/index.js";
import { successEnvelope } from "../../kernel/render/envelope.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { resolvePackDir } from "../../kernel/runtime/loadSession.js";
import { activePackPath } from "../../kernel/runtime/paths.js";
import {
  DEFAULT_HOSTNAME,
  DEFAULT_PORT,
  GRAPHQL_PATH,
  HEADERS_TIMEOUT_MS,
  KEEP_ALIVE_TIMEOUT_MS,
  LOOPBACK_HOSTS,
  MAX_BODY_BYTES,
  MAX_CONNECTIONS,
  MAX_QUEUED,
  RELOAD_POLL_MS,
  REQUEST_TIMEOUT_MS,
  WORKER_MEMORY_MB,
  WORKERS,
} from "./constants.js";
import { createServeHandler } from "./createServeHandler.js";
import { createWorkerPool } from "./createWorkerPool.js";
import { type Listening, listen } from "./listen.js";
import type { ServeData } from "./types.js";

/** The flags `serve` takes, as the dispatcher coerces them. */
export interface ServeParams {
  readonly hostname?: unknown;
  readonly port?: unknown;
  readonly cors?: unknown;
  readonly allowHost?: unknown;
}

/** The checked flags. */
export interface ServeOptions {
  readonly hostname: string;
  readonly port: number;
  readonly origins: readonly string[];
  /** Host names a request may address beyond the loopback names. */
  readonly allowHosts: readonly string[];
}

/** Whether a hostname is an address of the loopback interface. */
const isLoopback = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname === "::1" ||
  /^127(\.\d{1,3}){3}$/.test(hostname);

/** Whether a hostname listens on every interface. */
const isWildcard = (hostname: string): boolean =>
  hostname === "0.0.0.0" || hostname === "::";

/** A flag that may be repeated, as a list of strings. */
const listOf = (value: unknown): string[] =>
  value === undefined
    ? []
    : Array.isArray(value)
      ? value.map(String)
      : [String(value)];

/** The hostname as it is written in a URL: IPv6 in brackets. */
const urlHost = (hostname: string): string =>
  hostname.includes(":") ? `[${hostname}]` : hostname;

/**
 * Check and default the flags.
 *
 * @param params - The coerced flags.
 * @returns The options to serve with.
 * @throws PragmaError INVALID_INPUT for a port out of range, an empty
 *   hostname, or a CORS origin that is not exactly `scheme://host[:port]`.
 */
export function readServeOptions(params: ServeParams): ServeOptions {
  const hostname =
    params.hostname === undefined ? DEFAULT_HOSTNAME : String(params.hostname);
  if (hostname.trim() === "") {
    throw PragmaError.invalidInput("hostname", hostname, {
      recovery: { message: "Pass an address or a host name to listen on." },
    });
  }
  const port = params.port === undefined ? DEFAULT_PORT : Number(params.port);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw PragmaError.invalidInput("port", String(params.port), {
      recovery: {
        message:
          "--port must be a whole number from 0 to 65535 (0 picks a free one).",
      },
    });
  }
  const origins = listOf(params.cors).map((value) => {
    let origin: string | undefined;
    try {
      const url = new URL(value);
      origin =
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin === value
          ? url.origin
          : undefined;
    } catch {
      origin = undefined;
    }
    if (origin === undefined) {
      throw PragmaError.invalidInput("cors", value, {
        recovery: {
          message:
            "--cors takes one origin, written exactly as a browser sends it (http://localhost:5173), and may be repeated; there is no wildcard.",
        },
      });
    }
    return origin;
  });
  const allowHosts = listOf(params.allowHost).map((value) => {
    // A host name or an IP address as a client writes it, and nothing else:
    // no wildcard, no user, no port, no path.
    const name = /^\[[0-9a-fA-F:.]+\]$/.test(value)
      ? value.toLowerCase()
      : /^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value)
        ? value.toLowerCase()
        : undefined;
    if (name === undefined) {
      throw PragmaError.invalidInput("allow-host", value, {
        recovery: {
          message:
            "--allow-host takes one host name or address a client uses to reach this server, such as docs.internal or 10.0.0.5, with no wildcard, user or port; repeat for more.",
        },
      });
    }
    return name;
  });
  return { hostname, port, origins, allowHosts };
}

/**
 * The host names a request may address: the loopback names, the address
 * listened on (unless it is every interface), and the names allowed by hand.
 */
export function allowedHosts(options: ServeOptions): string[] {
  return [
    ...new Set([
      ...LOOPBACK_HOSTS,
      ...(isWildcard(options.hostname) ? [] : [urlHost(options.hostname)]),
      ...options.allowHosts,
    ]),
  ];
}

/** The worker module, beside this one in source and in the build alike. */
const WORKER_URL = new URL(
  import.meta.url.endsWith(".ts") ? "./serveWorker.ts" : "./serveWorker.js",
  import.meta.url,
);

/** Wait for SIGINT or SIGTERM, then stop listening for them. */
function nextSignal(): Promise<NodeJS.Signals> {
  return new Promise((resolve) => {
    const stop = (signal: NodeJS.Signals): void => {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
      resolve(signal);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}

/**
 * Serve the project's pack over GraphQL until a signal arrives.
 *
 * @param params - The coerced flags.
 * @param runtime - The per-invocation runtime.
 * @returns The address, as `stopped`, once a signal closed the server.
 * @throws PragmaError INVALID_INPUT for a bad flag, STORE_UNAVAILABLE when
 *   the store is not built, UNSUPPORTED when the address cannot be bound.
 * @note Impure — starts worker threads, binds a socket, writes the ready
 *   line to stdout, watches the store pointer, waits for a signal.
 */
export async function runServe(
  params: ServeParams,
  runtime: PragmaRuntime,
): Promise<ServeData> {
  const options = readServeOptions(params);
  const context = { cwd: runtime.cwd, loadConfig: runtime.loadConfig };
  const { dir } = await resolvePackDir(context);
  const pool = createWorkerPool({
    workerUrl: WORKER_URL,
    dir,
    size: WORKERS,
    memoryMb: WORKER_MEMORY_MB,
    maxQueued: MAX_QUEUED,
    log: (line) => process.stderr.write(`${line}\n`),
  });
  try {
    await pool.ready;
  } catch {
    await pool.close();
    throw PragmaError.storeUnavailable(
      "The store cannot be opened; the reason is above.",
    );
  }
  const hosts = allowedHosts(options);
  const handler = createServeHandler(
    (request, timeoutMs) => pool.run(request, timeoutMs),
    {
      path: GRAPHQL_PATH,
      origins: options.origins,
      hosts,
      timeoutMs: REQUEST_TIMEOUT_MS,
    },
  );

  let server: Listening;
  try {
    server = await listen(handler, {
      hostname: options.hostname,
      port: options.port,
      maxBodyBytes: MAX_BODY_BYTES,
      requestTimeoutMs: REQUEST_TIMEOUT_MS,
      headersTimeoutMs: HEADERS_TIMEOUT_MS,
      keepAliveTimeoutMs: KEEP_ALIVE_TIMEOUT_MS,
      maxConnections: MAX_CONNECTIONS,
    });
  } catch (error) {
    await pool.close();
    const code = (error as { code?: unknown }).code;
    throw new PragmaError({
      code: "UNSUPPORTED",
      message:
        code === "EADDRINUSE"
          ? `Port ${options.port} on ${options.hostname} is already in use.`
          : `Cannot listen on ${options.hostname}:${options.port} (${String(code ?? error)}).`,
      recovery: {
        message: "Pass another port, or a hostname this machine has.",
        cli: `${BIN_NAME} serve --port 0`,
      },
    });
  }

  // A rebuilt store (`sources update`) moves the project's pointer: serve
  // the new pack. Polled, because a watch on a file that is replaced by a
  // rename does not survive the rename everywhere.
  let served = dir;
  const pointer = activePackPath(runtime.cwd);
  watchFile(pointer, { interval: RELOAD_POLL_MS }, () => {
    resolvePackDir(context)
      .then(({ dir: next }) => {
        if (next === served) return;
        served = next;
        pool.reload(next);
        process.stderr.write(`serving the rebuilt store ${next}\n`);
      })
      .catch(() => undefined);
  });

  const url = `http://${urlHost(options.hostname)}:${server.port}${GRAPHQL_PATH}`;
  if (!isLoopback(options.hostname)) {
    process.stderr.write(
      `warning: listening on ${options.hostname}, beyond this machine; requests must address ${hosts.join(", ")} (add names with --allow-host)\n`,
    );
  }
  // Listen for the stop signals before saying the server is ready, so a
  // signal sent the moment the line appears stops it cleanly.
  const stopped = nextSignal();
  const ready: ServeData = { url, state: "ready" };
  process.stdout.write(
    `${
      runtime.globalFlags.format === "json"
        ? JSON.stringify(successEnvelope(ready))
        : `graph ready at ${url}`
    }\n`,
  );

  let failure: unknown;
  await Promise.race([
    stopped,
    pool.fatal.catch((error: unknown) => {
      failure = error;
    }),
  ]);
  unwatchFile(pointer);
  await Promise.all([server.close(), pool.close()]);
  if (failure !== undefined) {
    throw new PragmaError({
      code: "UNSUPPORTED",
      message: failure instanceof Error ? failure.message : String(failure),
      recovery: {
        message:
          "The reasons are above; a store that cannot be opened usually needs a sources update.",
      },
    });
  }
  return { url, state: "stopped" };
}
