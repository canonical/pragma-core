/**
 * A worker thread of `serve`: it opens the pack it is given, then answers
 * each request it is sent with the executor.
 *
 * Messages in: `{ id, request }`. Messages out: `{ kind: "ready" }` once the
 * pack is open, `{ kind: "failed", message }` when it cannot be, and
 * `{ kind: "answer", id, response }`.
 */

import { parentPort, workerData } from "node:worker_threads";
import { createExecutor, type ExecutorLimits } from "./createExecutor.js";
import { openPack } from "./openPack.js";
import type { ServeRequest } from "./types.js";

const port = parentPort;
if (port === null) throw new Error("serveWorker runs as a worker thread.");

try {
  const { dir, limits } = workerData as {
    dir: string;
    limits: ExecutorLimits;
  };
  const pack = await openPack(dir);
  const execute = createExecutor(pack.schema, pack.context, limits);
  port.on("message", async (message: { id: number; request: ServeRequest }) => {
    const response = await execute(message.request);
    port.postMessage({ kind: "answer", id: message.id, response });
  });
  port.postMessage({ kind: "ready" });
} catch (error) {
  port.postMessage({
    kind: "failed",
    message: error instanceof Error ? error.message : String(error),
  });
}
