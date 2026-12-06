/**
 * Listen on a hostname and port, and hand every request to a fetch-style
 * handler.
 *
 * The command line runs on Node, whose HTTP server speaks in its own request
 * and response objects; the handler speaks the platform's `Request` and
 * `Response`. This is the adapter between the two, and it is where the size
 * of a request body is bounded: the body is read in chunks and the request
 * is refused once it passes the limit, before anything parses it.
 */

import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo, Socket } from "node:net";

/** A fetch-style handler, told when the request's first byte arrived. */
export type Handler = (
  request: Request,
  startedAt: number,
) => Promise<Response>;

/** The socket limits a server applies. */
export interface ListenOptions {
  readonly hostname: string;
  readonly port: number;
  readonly maxBodyBytes: number;
  /** How long a whole request may take to arrive. */
  readonly requestTimeoutMs: number;
  /** How long its headers may take to arrive. */
  readonly headersTimeoutMs: number;
  /** How long an idle kept-alive connection stays open. */
  readonly keepAliveTimeoutMs: number;
  /** The most connections open at once. */
  readonly maxConnections: number;
}

/** A listening server: the port it took, and how to stop it. */
export interface Listening {
  /** The port listened on (the one asked for, or the one given for 0). */
  readonly port: number;
  /** Stop listening and close every open connection. */
  close(): Promise<void>;
}

/** Thrown when a request body passes the limit. */
class BodyTooLarge extends Error {}

/** Read a request body, refusing it once it passes `limit` bytes. */
async function readBody(
  request: IncomingMessage,
  limit: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new BodyTooLarge();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Write a platform `Response` to a Node response. */
async function writeResponse(
  response: Response,
  out: ServerResponse,
): Promise<void> {
  const body = Buffer.from(await response.arrayBuffer());
  out.writeHead(response.status, Object.fromEntries(response.headers));
  out.end(body);
}

/** Answer with a JSON error, without involving the handler. */
function writeError(out: ServerResponse, status: number, message: string) {
  out.writeHead(status, { "Content-Type": "application/json" });
  out.end(JSON.stringify({ errors: [{ message }] }));
}

/**
 * Turn one Node request into a platform request, run the handler, write the
 * answer. Never throws: a request that cannot be read is answered with an
 * error and the connection is closed.
 */
async function answer(
  handler: Handler,
  request: IncomingMessage,
  out: ServerResponse,
  maxBodyBytes: number,
): Promise<void> {
  const startedAt = Date.now();
  try {
    const method = request.method ?? "GET";
    const body =
      method === "GET" || method === "HEAD" || method === "OPTIONS"
        ? undefined
        : await readBody(request, maxBodyBytes);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined) continue;
      headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    }
    const url = new URL(request.url ?? "/", "http://serve.invalid");
    const platformRequest = new Request(url.href, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    });
    await writeResponse(await handler(platformRequest, startedAt), out);
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      writeError(
        out,
        413,
        `The request body is larger than ${maxBodyBytes} bytes.`,
      );
      request.destroy();
      return;
    }
    if (!out.headersSent) writeError(out, 400, "The request cannot be read.");
    else out.destroy();
  }
}

/**
 * Listen and serve.
 *
 * @param handler - The fetch-style handler every request goes to.
 * @param options - The hostname and port to bind exactly, and the limits on
 *   bodies, slow clients and open connections.
 * @returns The listening server, once it listens.
 * @throws The listen error (`EADDRINUSE`, `EADDRNOTAVAIL`, …) when it cannot.
 * @note Impure — binds a socket.
 */
export function listen(
  handler: Handler,
  options: ListenOptions,
): Promise<Listening> {
  const server: Server = createServer(
    {
      requestTimeout: options.requestTimeoutMs,
      headersTimeout: options.headersTimeoutMs,
      keepAliveTimeout: options.keepAliveTimeoutMs,
      // Node enforces the two timeouts above only on this sweep (30 s by
      // default): every second, so a trickling client is cut on time.
      connectionsCheckingInterval: 1_000,
    },
    (request, out) => {
      const socket = request.socket;
      busy.add(socket);
      out.once("close", () => {
        busy.delete(socket);
        lastActive.set(socket, Date.now());
      });
      void answer(handler, request, out, options.maxBodyBytes);
    },
  );
  // Past the cap, the connection idle the longest (one with no request in
  // flight) is closed to make room, so idle or trickling sockets cannot
  // lock out a client that has something to ask. When every connection is
  // busy, the new one is closed instead.
  const open: Socket[] = [];
  const busy = new Set<Socket>();
  const lastActive = new WeakMap<Socket, number>();
  server.on("connection", (socket: Socket) => {
    lastActive.set(socket, Date.now());
    open.push(socket);
    socket.once("close", () => {
      const index = open.indexOf(socket);
      if (index >= 0) open.splice(index, 1);
      busy.delete(socket);
    });
    if (open.length <= options.maxConnections) return;
    const idle = open
      .filter((each) => each !== socket && !busy.has(each))
      .sort((a, b) => (lastActive.get(a) ?? 0) - (lastActive.get(b) ?? 0))[0];
    (idle ?? socket).destroy();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.hostname, () => {
      server.removeListener("error", reject);
      resolve({
        port: (server.address() as AddressInfo).port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
