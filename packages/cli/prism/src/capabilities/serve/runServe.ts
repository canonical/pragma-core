/**
 * The `serve` run body: check the flags, serve the session's schema until a
 * signal arrives, then close.
 *
 * The schema and the store are the ones every other read is answered from
 * (the runtime's store session), so `serve` serves exactly what `graph query`
 * reads. It prints one line once it listens, writes nothing per request, and
 * closes every connection on SIGINT or SIGTERM. Lazily imported by
 * `serve.verb.ts`, so neither the engine's HTTP handler nor `node:http` lands
 * on the help or completion path.
 */

import { BIN_NAME } from "../../constants.js";
import { PragmaError } from "../../kernel/error/index.js";
import { successEnvelope } from "../../kernel/render/envelope.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import {
  DEFAULT_HOSTNAME,
  DEFAULT_PORT,
  GRAPHQL_PATH,
  LOOPBACK_HOSTS,
  MAX_BODY_BYTES,
  REQUEST_TIMEOUT_MS,
} from "./constants.js";
import { createServeHandler } from "./createServeHandler.js";
import { type Listening, listen } from "./listen.js";
import type { ServeData } from "./types.js";

/** The flags `serve` takes, as the dispatcher coerces them. */
export interface ServeParams {
  readonly hostname?: unknown;
  readonly port?: unknown;
  readonly cors?: unknown;
}

/** The checked flags. */
export interface ServeOptions {
  readonly hostname: string;
  readonly port: number;
  readonly origins: readonly string[];
}

/** Whether a hostname is an address of the loopback interface. */
const isLoopback = (hostname: string): boolean =>
  hostname === "localhost" ||
  hostname === "::1" ||
  /^127(\.\d{1,3}){3}$/.test(hostname);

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
  const raw =
    params.cors === undefined
      ? []
      : Array.isArray(params.cors)
        ? params.cors.map(String)
        : [String(params.cors)];
  const origins = raw.map((value) => {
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
  return { hostname, port, origins };
}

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
 * Serve the runtime's store session over GraphQL until a signal arrives.
 *
 * @param params - The coerced flags.
 * @param runtime - The per-invocation runtime (its store is booted).
 * @returns The address, as `stopped`, once a signal closed the server.
 * @throws PragmaError INVALID_INPUT for a bad flag, STORE_UNAVAILABLE when
 *   the store is not built, UNSUPPORTED when the address cannot be bound.
 * @note Impure — binds a socket, writes the ready line to stdout, waits for
 *   a signal.
 */
export async function runServe(
  params: ServeParams,
  runtime: PragmaRuntime,
): Promise<ServeData> {
  const options = readServeOptions(params);
  const session = await runtime.store.get();
  const handler = createServeHandler(
    session.schema,
    () => session.createContext(session.store),
    {
      path: GRAPHQL_PATH,
      origins: options.origins,
      hosts: isLoopback(options.hostname) ? LOOPBACK_HOSTS : undefined,
      timeoutMs: REQUEST_TIMEOUT_MS,
    },
  );

  let server: Listening;
  try {
    server = await listen(handler, {
      hostname: options.hostname,
      port: options.port,
      maxBodyBytes: MAX_BODY_BYTES,
    });
  } catch (error) {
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

  const url = `http://${urlHost(options.hostname)}:${server.port}${GRAPHQL_PATH}`;
  const ready: ServeData = { url, state: "ready" };
  process.stdout.write(
    `${
      runtime.globalFlags.format === "json"
        ? JSON.stringify(successEnvelope(ready))
        : `graph ready at ${url}`
    }\n`,
  );

  await nextSignal();
  await server.close();
  return { url, state: "stopped" };
}
