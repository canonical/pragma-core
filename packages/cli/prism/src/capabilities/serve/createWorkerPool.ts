/**
 * A small pool of worker threads that execute `serve`'s queries, each with
 * its own copy of the store.
 *
 * Validation and execution of a GraphQL query are synchronous stretches of
 * work: a timer on the listening thread cannot interrupt them, and a query
 * that allocates without bound takes the whole process down. In a worker
 * thread, both have a hard bound. Each worker runs with a heap limit
 * (`resourceLimits`), and the pool terminates a worker whose request passes
 * its deadline, whose request passes its value budget, or that runs out of
 * memory, answers that request with one error, and starts a fresh worker in
 * its place. The listening thread never runs a query, so it keeps answering.
 */

import { Worker } from "node:worker_threads";
import type { ExecutorLimits } from "./createExecutor.js";
import type { ServeRequest, ServeResponse } from "./types.js";

/** How the pool is built. */
export interface WorkerPoolOptions {
  /** The worker module (`serveWorker`). */
  readonly workerUrl: URL;
  /** The pack each worker opens. */
  readonly dir: string;
  readonly size: number;
  /** Each worker's heap limit, in megabytes. */
  readonly memoryMb: number;
  /** The most requests waiting for a worker. */
  readonly maxQueued: number;
  /** Lower executor limits, for tests. */
  readonly limits?: ExecutorLimits;
}

/** A running pool. */
export interface WorkerPool {
  /**
   * Settles once every worker has opened the pack, or rejects with the
   * reason the first one could not.
   */
  readonly ready: Promise<void>;
  /** Execute a request within `timeoutMs`; always resolves with an answer. */
  run(request: ServeRequest, timeoutMs: number): Promise<ServeResponse>;
  /** Replace every worker with one that opens `dir`. */
  reload(dir: string): void;
  /** Stop every worker; a running request is answered with an error. */
  close(): Promise<void>;
}

/** A JSON answer carrying one GraphQL-shaped error. */
const errorAnswer = (status: number, message: string): ServeResponse => ({
  status,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ errors: [{ message }] }),
});

/** A request waiting for, or running on, a worker. */
interface Job {
  readonly id: number;
  readonly request: ServeRequest;
  readonly settle: (response: ServeResponse) => void;
  readonly timer: ReturnType<typeof setTimeout>;
  slot?: Slot;
}

/** One worker and its state. */
interface Slot {
  worker: Worker;
  ready: boolean;
  job?: Job;
  /** Why the worker could not open the pack, when it could not. */
  failed?: string;
  /** Opened a pack that has since been replaced: restart once idle. */
  stale?: boolean;
}

/**
 * Start a pool.
 *
 * @param options - The worker module, the pack, and the limits.
 * @returns The running pool.
 * @note Impure — starts worker threads.
 */
export function createWorkerPool(options: WorkerPoolOptions): WorkerPool {
  let dir = options.dir;
  let nextId = 0;
  let closed = false;
  const queue: Job[] = [];
  const slots: Slot[] = [];
  let markReady: () => void = () => undefined;
  let markFailed: (error: Error) => void = () => undefined;
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve;
    markFailed = reject;
  });
  // A rejection nobody awaits must not surface as unhandled.
  ready.catch(() => undefined);

  const finish = (job: Job, response: ServeResponse): void => {
    clearTimeout(job.timer);
    const queued = queue.indexOf(job);
    if (queued >= 0) queue.splice(queued, 1);
    const slot = job.slot;
    if (slot?.job === job) {
      slot.job = undefined;
      if (slot.stale) replace(slot);
    }
    job.settle(response);
  };

  const dispatch = (): void => {
    for (const slot of slots) {
      if (slot.failed !== undefined) {
        for (const job of [...queue]) {
          finish(
            job,
            errorAnswer(503, `The store cannot be opened: ${slot.failed}`),
          );
        }
        return;
      }
      if (!slot.ready || slot.job !== undefined) continue;
      const job = queue.shift();
      if (job === undefined) return;
      slot.job = job;
      job.slot = slot;
      slot.worker.postMessage({ id: job.id, request: job.request });
    }
  };

  const spawn = (slot?: Slot): Slot => {
    const worker = new Worker(options.workerUrl, {
      workerData: { dir, limits: options.limits ?? {} },
      resourceLimits: { maxOldGenerationSizeMb: options.memoryMb },
    });
    const own: Slot = slot ?? { worker, ready: false };
    own.worker = worker;
    own.ready = false;
    own.failed = undefined;
    own.stale = false;
    worker.on(
      "message",
      (message: {
        kind: string;
        id?: number;
        response?: ServeResponse;
        message?: string;
      }) => {
        if (own.worker !== worker) return;
        if (message.kind === "ready") {
          own.ready = true;
          if (slots.every((slot) => slot.ready)) markReady();
        } else if (message.kind === "failed") {
          own.failed = message.message ?? "unknown";
          markFailed(new Error(own.failed));
        } else if (
          message.kind === "answer" &&
          own.job !== undefined &&
          own.job.id === message.id &&
          message.response
        ) {
          finish(own.job, message.response);
        } else if (
          message.kind === "exceeded" &&
          own.job !== undefined &&
          own.job.id === message.id
        ) {
          const job = own.job;
          replace(own);
          finish(
            job,
            errorAnswer(
              400,
              "The query resolves too many values; ask for fewer.",
            ),
          );
        }
        dispatch();
      },
    );
    worker.on("error", (error: Error & { code?: string }) => {
      if (own.worker !== worker) return;
      const job = own.job;
      replace(own);
      if (job !== undefined) {
        finish(
          job,
          error.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? errorAnswer(
                503,
                "The query needed more memory than a request may use; ask for less.",
              )
            : errorAnswer(500, "Internal server error"),
        );
      }
      dispatch();
    });
    worker.on("exit", () => {
      if (own.worker !== worker || closed) return;
      const job = own.job;
      replace(own);
      if (job !== undefined)
        finish(job, errorAnswer(500, "Internal server error"));
      dispatch();
    });
    return own;
  };

  /** Stop a slot's worker and start a fresh one in its place. */
  const replace = (slot: Slot): void => {
    const old = slot.worker;
    slot.job = undefined;
    if (!closed) spawn(slot);
    void old.terminate();
  };

  for (let i = 0; i < options.size; i++) slots.push(spawn());

  return {
    ready,
    run(request, timeoutMs) {
      return new Promise<ServeResponse>((resolve) => {
        if (closed) {
          resolve(errorAnswer(503, "The server is stopping."));
          return;
        }
        if (queue.length >= options.maxQueued) {
          resolve(errorAnswer(503, "The server is busy; try again shortly."));
          return;
        }
        const id = nextId++;
        const job: Job = {
          id,
          request,
          settle: resolve,
          timer: setTimeout(() => {
            if (job.slot !== undefined && job.slot.job === job)
              replace(job.slot);
            finish(
              job,
              errorAnswer(
                503,
                `The query did not finish within ${Math.round(timeoutMs / 1000)} seconds.`,
              ),
            );
            dispatch();
          }, timeoutMs),
        };
        queue.push(job);
        dispatch();
      });
    },
    reload(next) {
      dir = next;
      for (const slot of slots) {
        // A running request finishes on the store it started on.
        if (slot.job === undefined) replace(slot);
        else slot.stale = true;
      }
    },
    async close() {
      closed = true;
      for (const job of [...queue])
        finish(job, errorAnswer(503, "The server is stopping."));
      for (const slot of slots) {
        if (slot.job !== undefined)
          finish(slot.job, errorAnswer(503, "The server is stopping."));
      }
      await Promise.all(slots.map((slot) => slot.worker.terminate()));
    },
  };
}
