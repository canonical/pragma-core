/**
 * The worker thread a declared check's checker runs in. It imports the
 * checker's module, then checks each file's text it is sent and posts back
 * what the checker returned, cut to the bounds it was given. It reads no file:
 * the text arrives already read and verified.
 *
 * Messages in: `{ id, source }`. Messages out: `{ kind: "ready" }` once the
 * checker is loaded, `{ kind: "failed" }` when it cannot be, and
 * `{ kind: "answer", id, findings, more }` or `{ kind: "threw", id }`.
 *
 * It imports nothing of the program, so it runs as it is from source and
 * from the build alike.
 */

import { parentPort, workerData } from "node:worker_threads";

const port = parentPort;
if (port === null) throw new Error("checkWorker runs as a worker thread.");

const { moduleUrl, exportName, findings, messageLength } = workerData as {
  moduleUrl: string;
  exportName: string;
  findings: number;
  messageLength: number;
};

/** Cut what a checker returned to the bounds, before it is copied out. */
function cutResult(result: unknown): { findings: unknown; more: number } {
  if (!Array.isArray(result)) return { findings: result, more: 0 };
  return {
    findings: result.slice(0, findings).map((entry: unknown) => {
      if (typeof entry !== "object" || entry === null) return entry;
      const { message } = entry as { message?: unknown };
      return typeof message === "string" && message.length > messageLength
        ? { ...entry, message: `${message.slice(0, messageLength)}…` }
        : entry;
    }),
    more: Math.max(0, result.length - findings),
  };
}

try {
  const module = (await import(moduleUrl)) as Record<string, unknown>;
  const checker = module[exportName];
  if (typeof checker !== "function") throw new Error("not a function");
  port.on("message", async (message: { id: number; source: unknown }) => {
    try {
      const result = await checker(message.source);
      port.postMessage({
        kind: "answer",
        id: message.id,
        ...cutResult(result),
      });
    } catch {
      port.postMessage({ kind: "threw", id: message.id });
    }
  });
  port.postMessage({ kind: "ready" });
} catch {
  port.postMessage({ kind: "failed" });
}
