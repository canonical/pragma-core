import { Worker } from "node:worker_threads";
import type { CheckerSource } from "../../kernel/distribution/index.js";
import type { CheckBounds, CheckerAnswer, CheckerWorker } from "./types.js";

/** The worker module, beside this one in source and in the build alike. */
const WORKER_URL = new URL(
  /* v8 ignore next -- the build runs the emitted worker; the suite, the source */
  import.meta.url.endsWith(".ts") ? "./checkWorker.ts" : "./checkWorker.js",
  import.meta.url,
);

/**
 * Start the worker thread a declared check's checker runs in; `ready` says
 * whether it loaded the checker. The worker has a heap cap (`bounds.memoryMb`),
 * no environment, and output that goes nowhere, so a checker that prints
 * cannot write into the MCP server's stream. Each file is sent as its text,
 * and answered as what the checker returned, cut to the bounds; when the
 * worker runs out of memory or stops, every pending and later file is
 * answered with that end, and `stop` terminates it at once, whatever it is
 * doing.
 *
 * @param moduleUrl - The checker's module.
 * @param exportName - The checker's export.
 * @param bounds - The heap cap, and the bounds on findings and messages.
 * @param workerUrl - The worker module (the built one, in tests).
 * @returns The worker, at once, so it can be stopped while it still starts.
 * @note Impure — starts a thread.
 */
export default function startCheckerWorker(
  moduleUrl: string,
  exportName: string,
  bounds: Pick<CheckBounds, "memoryMb" | "findings" | "messageLength">,
  workerUrl: URL = WORKER_URL,
): CheckerWorker {
  const worker = new Worker(workerUrl, {
    workerData: {
      moduleUrl,
      exportName,
      findings: bounds.findings,
      messageLength: bounds.messageLength,
    },
    resourceLimits: { maxOldGenerationSizeMb: bounds.memoryMb },
    env: {},
    stdout: true,
    stderr: true,
  });
  worker.stdout.resume();
  worker.stderr.resume();

  let ended: CheckerAnswer | undefined;
  const pending = new Map<number, (answer: CheckerAnswer) => void>();
  const end = (answer: CheckerAnswer): void => {
    ended ??= answer;
    for (const settle of pending.values()) settle(ended);
    pending.clear();
  };
  let ready: (loaded: boolean) => void = () => {};
  const loaded = new Promise<boolean>((resolve) => {
    ready = resolve;
  });

  worker.on(
    "message",
    (
      message:
        | { readonly kind: "ready" }
        | { readonly kind: "failed" }
        | {
            readonly kind: "answer";
            readonly id: number;
            readonly findings: unknown;
            readonly more: number;
          }
        | { readonly kind: "threw"; readonly id: number },
    ) => {
      if (message.kind === "ready" || message.kind === "failed") {
        ready(message.kind === "ready");
        return;
      }
      const settle = pending.get(message.id);
      pending.delete(message.id);
      settle?.(message);
    },
  );
  worker.on("error", (error: NodeJS.ErrnoException) => {
    end({
      kind: error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "memory" : "stopped",
    });
    ready(false);
  });
  worker.on("exit", () => {
    end({ kind: "stopped" });
    ready(false);
  });

  let next = 0;
  return {
    ready: () => loaded,
    check(source: CheckerSource): Promise<CheckerAnswer> {
      if (ended !== undefined) return Promise.resolve(ended);
      const id = next++;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        worker.postMessage({ id, source });
      });
    },
    async stop(): Promise<void> {
      await worker.terminate();
    },
  };
}
