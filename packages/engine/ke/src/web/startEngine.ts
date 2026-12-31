import * as oxigraph from "oxigraph/web.js";
import type { Engine } from "../lib/types.js";

// Oxigraph publishes an ES module without saying so in its manifest, so the
// compiler reads its default export as one of a CommonJS module, one level
// too deep.
const start = oxigraph.default as unknown as typeof oxigraph.default.default;

/** The start that is pending or done; undefined before one and after a failure that leaves no engine. */
let started: Promise<Engine> | undefined;

/** Whether a start was given an address, which is fetched, not the file. */
function isAddress(input: unknown): input is string | URL | Request {
  return (
    typeof input === "string" ||
    input instanceof URL ||
    input instanceof Request
  );
}

// A module or an ArrayBuffer made in an iframe or another context is no
// instance of the class of this one, so both are known by their tag.

/** Whether a start was given the compiled module. */
function isModule(input: unknown): input is WebAssembly.Module {
  return (
    Object.prototype.toString.call(input) === "[object WebAssembly.Module]"
  );
}

/** Whether a start was given the bytes of the file. */
function isBytes(
  input: unknown,
): input is ArrayBuffer | ArrayBufferView<ArrayBuffer> {
  return (
    ArrayBuffer.isView(input) ||
    Object.prototype.toString.call(input) === "[object ArrayBuffer]"
  );
}

/**
 * Name what a start was given, for the message of its failure. An address is
 * never printed: it can hold a secret, and the caller has it.
 */
function describeInput(input: unknown): string {
  if (input instanceof Request) return "the Request given";
  if (isAddress(input)) return "the address given";
  if (isModule(input)) return "the module given";
  if (isBytes(input)) return "the bytes given";
  return "what was given";
}

/**
 * Reject a step of a start, with an error that says what the start was given
 * and what went wrong, and holds what the step failed with as its cause.
 */
function fail(input: unknown, explanation: string, cause?: unknown): never {
  throw new Error(
    `Starting Oxigraph's WebAssembly from ${describeInput(input)} failed: ${explanation}`,
    cause === undefined ? undefined : { cause },
  );
}

// What fetching and reading fail with is the platform's own error, whose text
// can hold the address, so the message leaves that text on the cause.
const SEE_CAUSE =
  "See the cause of this error for what the platform rejected with.";

/** Say that the file could not be compiled, with what, and what that may mean. */
function describeCompileFailure(cause: unknown): string {
  return `it could not be compiled as WebAssembly (${cause}). It may be a page in place of the file, an incomplete download, or a host that forbids compiling WebAssembly.`;
}

/**
 * Fetch the file at an address and compile it: while it arrives when the
 * answer is served as `application/wasm`, which is the only type the
 * platform compiles a stream of, otherwise once it is read whole.
 */
async function compileAddress(
  input: string | URL | Request,
): Promise<WebAssembly.Module> {
  const response = await fetch(input).catch((cause) =>
    fail(input, `the file could not be fetched. ${SEE_CAUSE}`, cause),
  );
  if (!response.ok) {
    fail(input, `the answer was not ok: its status is ${response.status}.`);
  }
  if (
    typeof WebAssembly.compileStreaming === "function" &&
    response.headers.get("Content-Type") === "application/wasm"
  ) {
    return WebAssembly.compileStreaming(response).catch((cause) =>
      fail(
        input,
        cause instanceof WebAssembly.CompileError
          ? describeCompileFailure(cause)
          : `the answer could not be read. ${SEE_CAUSE}`,
        cause,
      ),
    );
  }
  const bytes = await response
    .arrayBuffer()
    .catch((cause) =>
      fail(input, `the answer could not be read. ${SEE_CAUSE}`, cause),
    );
  return WebAssembly.compile(bytes).catch((cause) =>
    fail(input, describeCompileFailure(cause), cause),
  );
}

/**
 * Compile what a start was given, unless it is compiled already. Bytes are
 * handed to the platform where they are: `startEngine()` does not copy them.
 * What it does not take, which code without types can pass, is rejected.
 */
async function compileInput(input: unknown): Promise<WebAssembly.Module> {
  if (isAddress(input)) return compileAddress(input);
  if (isBytes(input)) {
    // The platform refuses a `DataView` as the bytes to compile, so a view is
    // read as bytes over the same memory.
    const bytes = ArrayBuffer.isView(input)
      ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : input;
    return WebAssembly.compile(bytes).catch((cause) =>
      fail(input, describeCompileFailure(cause), cause),
    );
  }
  if (isModule(input)) return input;
  return fail(
    input,
    "startEngine() takes the address of the file (a string or a URL), a Request, the bytes (an ArrayBuffer or a view of one) or a compiled WebAssembly.Module. It fetches the file itself: pass the address, not the answer of a fetch.",
  );
}

/**
 * Start the engine `createStore()` runs on, from Oxigraph's build for the
 * web and the WebAssembly the caller names. It runs in a browser and in a
 * worker.
 *
 * The engine starts once. A call made while a start is pending shares it, its
 * failure included, and a call made after it is done gives the engine already
 * started: neither reads its argument.
 *
 * A start that fails before Oxigraph takes the compiled file, or because the
 * file does not match Oxigraph's JavaScript, leaves no engine, so the next
 * call starts again with its own argument. Any other failure of Oxigraph's
 * own step is treated as one that may leave Oxigraph half-started, which
 * cannot be undone. A failure to instantiate the file is among them, although
 * it leaves Oxigraph not started, because `startEngine()` does not tell these
 * failures apart. Every later call then rejects with that same error, and the
 * page or the worker must be loaded again.
 *
 * @param input - Oxigraph's `web_bg.wasm`, of the version installed beside
 *   this package: its address, a request for it, its bytes, or the module
 *   compiled from them. An address or a request is fetched by the call that
 *   starts the engine. An answer served as `application/wasm`, spelled so,
 *   is compiled while it arrives; one of another type is read whole first.
 * @returns The engine, for `createStore({ engine })`.
 * @note Impure — fetches when given an address or a request, and holds the
 *   start: Oxigraph keeps one WebAssembly memory for the whole module. Once a
 *   start has finished, Oxigraph's own start returns early; of two starts in
 *   flight, the last to finish would replace the memory of every store made
 *   since the first did.
 * @throws When the WebAssembly cannot be started. The message says what kind
 *   of input was given, never the address itself, and which step failed: the
 *   file could not be fetched, the answer was not ok, the answer could not
 *   be read, it could not be compiled, it does not match Oxigraph's
 *   JavaScript, or Oxigraph could not start it. The `cause` is the error
 *   that step failed with; an answer that was not ok has none. The message
 *   gives the text of the cause for the last three steps only; a compile
 *   error is the JavaScript engine's own and can quote the first bytes of the
 *   file. A `data:` address is the file itself, so the first bytes it holds
 *   can reach the message that way. When the file could not be fetched or
 *   read, the `cause` is the platform's own error, which may hold the address
 *   as it was given.
 * @throws When the call that starts the engine is given none of what the
 *   signature names, as code without types can pass. The message names what
 *   is taken, and no engine is left, so the next call starts again. A call
 *   that shares a start, or comes after one, does not read its argument and
 *   so does not throw this.
 *
 * @example
 * ```ts
 * import { createStore } from "@canonical/ke";
 * import { startEngine } from "@canonical/ke/web";
 *
 * const store = await createStore({
 *   engine: await startEngine("/oxigraph.wasm"),
 *   sources: [{ content: "<urn:a> <urn:b> <urn:c> ." }],
 * });
 * ```
 */
export default function startEngine(
  input:
    | string
    | URL
    | Request
    | ArrayBuffer
    | ArrayBufferView<ArrayBuffer>
    | WebAssembly.Module,
): Promise<Engine> {
  // Oxigraph keeps the instance before its last step, so a failure of that
  // step leaves it started without an engine that works. A failure to
  // instantiate leaves it not started, but only one of linking is told apart
  // here: every other failure of Oxigraph's step is held as the first kind.
  let mayBeHalfStarted = false;
  started ??= compileInput(input)
    .then((module) =>
      start({ module_or_path: module }).catch((cause) => {
        mayBeHalfStarted = !(cause instanceof WebAssembly.LinkError);
        return fail(
          input,
          mayBeHalfStarted
            ? `Oxigraph could not start it (${cause}). That may leave Oxigraph half-started, which cannot be undone, and startEngine() does not tell whether it did, so every later call fails with this error. Load the page or the worker again.`
            : `it does not match the JavaScript that starts it (${cause}), as a file from another Oxigraph version does not. Copy web_bg.wasm from the oxigraph installed beside @canonical/ke.`,
          cause,
        );
      }),
    )
    .then(
      // The engine is the Oxigraph module itself.
      () => oxigraph as unknown as Engine,
      (error) => {
        if (!mayBeHalfStarted) started = undefined;
        throw error;
      },
    );
  return started;
}
