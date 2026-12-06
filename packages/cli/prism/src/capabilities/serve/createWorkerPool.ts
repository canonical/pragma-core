/**
 * A small pool of worker threads that execute `serve`'s queries, each with
 * its own copy of the store.
 *
 * Validation and execution of a GraphQL query are synchronous stretches of
 * work: a timer on the listening thread cannot interrupt them, and a query
 * that allocates without bound takes the whole process down. In a worker
 * thread both have a hard bound: each worker runs with a heap limit
 * (`resourceLimits`), and the pool terminates a worker whose request passes
 * its deadline, or that runs out of memory or exits, answers that request
 * with one error, and starts a fresh worker in its place. Those are the only
 * restarts: a query past its value budget or its answer size is refused by
 * the worker itself, which keeps serving.
 *
 * Restarts back off (250 ms, doubling to 8 s, reset after a quiet minute),
 * and never stop: a client could otherwise make the server exit. While
 * restarts run at the longest backoff, one line a minute says so. A request
 * with less than {@link MIN_RUN_MS} left is answered at once and never
 * reaches a worker, so a client that sends its body slowly cannot cause a
 * restart. A worker that cannot
 * open the pack takes no requests while it retries; requests go to the
 * workers that can, and are answered with a generic error only when none
 * can. The reason is written to stderr, never to a client.
 */

import { Worker } from "node:worker_threads";
import type { ExecutorLimits } from "./createExecutor.js";
import type { ServeRequest, ServeResponse } from "./types.js";

/** The least time a request must have left to be given to a worker. */
export const MIN_RUN_MS = 250;

/** The window restarts are counted in. */
const RESTART_WINDOW_MS = 60_000;

/** The first restart delay; it doubles with each restart in the window. */
const FIRST_BACKOFF_MS = 250;

/** The longest restart delay. */
const MAX_BACKOFF_MS = 8_000;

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
  /** Where the reason a worker failed is written (stderr in the command). */
  readonly log?: (line: string) => void;
  /** The time limit a request had, for the message past it. */
  readonly timeLimitMs: number;
  /** Faster restarts and a lower floor, for tests. */
  readonly restarts?: { readonly firstBackoffMs: number };
  readonly minRunMs?: number;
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
  worker?: Worker;
  ready: boolean;
  job?: Job;
  /** The worker could not open the pack; it is being retried. */
  failed: boolean;
  /** Opened a pack that has since been replaced: restart once idle. */
  stale: boolean;
}

/**
 * Start a pool.
 *
 * @param options - The worker module, the pack, and the limits.
 * @returns The running pool.
 * @note Impure — starts worker threads.
 */
export function createWorkerPool(options: WorkerPoolOptions): WorkerPool {
  const log = options.log ?? (() => undefined);
  let dir = options.dir;
  let nextId = 0;
  let closed = false;
  const queue: Job[] = [];
  const slots: Slot[] = [];
  const restarts: number[] = [];

  let markReady: () => void = () => undefined;
  let markUnready: (error: Error) => void = () => undefined;
  const ready = new Promise<void>((resolve, reject) => {
    markReady = resolve;
    markUnready = reject;
  });
  ready.catch(() => undefined);
  let lastNotice = 0;

  const finish = (job: Job, response: ServeResponse): void => {
    clearTimeout(job.timer);
    const queued = queue.indexOf(job);
    if (queued >= 0) queue.splice(queued, 1);
    const slot = job.slot;
    if (slot?.job === job) {
      slot.job = undefined;
      if (slot.stale) restart(slot, 0);
    }
    job.settle(response);
  };

  const dispatch = (): void => {
    for (const slot of slots) {
      if (!slot.ready || slot.job !== undefined) continue;
      const job = queue.shift();
      if (job === undefined) return;
      slot.job = job;
      job.slot = slot;
      slot.worker?.postMessage({ id: job.id, request: job.request });
    }
    // No worker can open the pack: nothing queued will ever run.
    if (slots.every((slot) => slot.failed)) {
      for (const job of [...queue]) {
        finish(job, errorAnswer(503, "The store cannot be opened."));
      }
    }
  };

  const start = (slot: Slot): void => {
    const worker = new Worker(options.workerUrl, {
      workerData: { dir, limits: options.limits ?? {} },
      resourceLimits: { maxOldGenerationSizeMb: options.memoryMb },
    });
    slot.worker = worker;
    slot.ready = false;
    slot.stale = false;
    worker.on(
      "message",
      (message: {
        kind: string;
        id?: number;
        response?: ServeResponse;
        message?: string;
      }) => {
        if (slot.worker !== worker) return;
        if (message.kind === "ready") {
          slot.ready = true;
          slot.failed = false;
          if (slots.every((each) => each.ready)) markReady();
        } else if (message.kind === "failed") {
          slot.failed = true;
          log(`a worker cannot open the store: ${message.message ?? ""}`);
          markUnready(new Error(message.message ?? "unknown"));
          restart(slot);
        } else if (
          message.kind === "answer" &&
          slot.job !== undefined &&
          slot.job.id === message.id &&
          message.response
        ) {
          finish(slot.job, message.response);
        }
        dispatch();
      },
    );
    worker.on("error", (error: Error & { code?: string }) => {
      if (slot.worker !== worker) return;
      const job = slot.job;
      if (error.code !== "ERR_WORKER_OUT_OF_MEMORY") {
        log(`a worker stopped: ${error.message}`);
      }
      restart(slot);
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
      if (slot.worker !== worker || closed) return;
      const job = slot.job;
      restart(slot);
      if (job !== undefined) {
        finish(job, errorAnswer(500, "Internal server error"));
      }
      dispatch();
    });
  };

  /**
   * Stop a slot's worker and start a fresh one after the backoff, or give
   * up when restarts come too fast. `delay` overrides the backoff (a reload
   * is not a failure).
   */
  const restart = (slot: Slot, delay?: number): void => {
    const old = slot.worker;
    slot.worker = undefined;
    slot.ready = false;
    slot.job = undefined;
    void old?.terminate();
    if (closed) return;
    let wait = delay;
    if (wait === undefined) {
      const now = Date.now();
      while (
        restarts.length > 0 &&
        now - (restarts[0] as number) > RESTART_WINDOW_MS
      ) {
        restarts.shift();
      }
      restarts.push(now);
      wait = Math.min(
        (options.restarts?.firstBackoffMs ?? FIRST_BACKOFF_MS) *
          2 ** (restarts.length - 1),
        MAX_BACKOFF_MS,
      );
      if (wait === MAX_BACKOFF_MS && now - lastNotice > RESTART_WINDOW_MS) {
        lastNotice = now;
        log(
          `${restarts.length} worker restarts in the last minute; restarting every ${MAX_BACKOFF_MS / 1000} s`,
        );
      }
    }
    setTimeout(() => {
      if (!closed && slot.worker === undefined) start(slot);
    }, wait).unref();
  };

  for (let i = 0; i < options.size; i++) {
    const slot: Slot = { ready: false, failed: false, stale: false };
    slots.push(slot);
    start(slot);
  }

  return {
    ready,
    run(request, timeoutMs) {
      return new Promise<ServeResponse>((resolve) => {
        if (closed) {
          resolve(errorAnswer(503, "The server is stopping."));
          return;
        }
        if (timeoutMs < (options.minRunMs ?? MIN_RUN_MS)) {
          resolve(
            errorAnswer(
              503,
              `The request took most of the ${options.timeLimitMs / 1000} s limit to arrive.`,
            ),
          );
          return;
        }
        if (queue.length >= options.maxQueued) {
          resolve(errorAnswer(503, "The server is busy; try again shortly."));
          return;
        }
        const job: Job = {
          id: nextId++,
          request,
          settle: resolve,
          timer: setTimeout(() => {
            const slot = job.slot;
            if (slot !== undefined && slot.job === job) restart(slot);
            finish(
              job,
              errorAnswer(
                503,
                `The query did not finish within the ${options.timeLimitMs / 1000} s limit.`,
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
        if (slot.job === undefined) restart(slot, 0);
        else slot.stale = true;
      }
    },
    async close() {
      closed = true;
      for (const job of [...queue]) {
        finish(job, errorAnswer(503, "The server is stopping."));
      }
      for (const slot of slots) {
        if (slot.job !== undefined) {
          finish(slot.job, errorAnswer(503, "The server is stopping."));
        }
      }
      await Promise.all(slots.map((slot) => slot.worker?.terminate()));
    },
  };
}
