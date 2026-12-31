import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import createStore from "../lib/createStore.js";
import { SHACL_PREFIXES } from "../testing/fixtures.js";

// What a start that fails says, and what it leaves for the next call. Each
// test imports a copy of the module that has started nothing, as those of
// startEngine.test.ts do. A message is held by the package's own words and by
// the text of the cause where the message gives it, never by the words of
// the platform, which change with its version.

const WASM = readFileSync(
  createRequire(import.meta.url).resolve("oxigraph/web_bg.wasm"),
);
const ADDRESS = "https://example.org/oxigraph.wasm";
const DATA = `${SHACL_PREFIXES}
ex:a a ex:C ; ex:name "A" . ex:b a ex:C .`;

/** A WebAssembly name: its length, then its bytes. */
const name = (text: string): number[] => [
  text.length,
  ...new TextEncoder().encode(text),
];
const HEADER = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
/** The type section of a module with one type, a function of nothing. */
const TYPES = [0x01, 0x04, 0x01, 0x60, 0x00, 0x00];
const IMPORT = [
  0x01,
  ...name("./web_bg.js"),
  ...name("__wbg_of_another_version"),
  0x00,
  0x00,
];
/**
 * A valid module that imports a function Oxigraph's JavaScript does not
 * offer, as the WebAssembly of another Oxigraph version does.
 */
const OTHER_VERSION = new Uint8Array([
  ...HEADER,
  ...TYPES,
  0x02,
  IMPORT.length,
  ...IMPORT,
]);
/**
 * A valid module that exports nothing, so Oxigraph instantiates it, keeps
 * the instance, and then fails on the first export it calls.
 */
const EMPTY = new Uint8Array(HEADER);
/**
 * A valid module whose start function traps, so it is never instantiated
 * and Oxigraph keeps nothing.
 */
const TRAPS = new Uint8Array([
  ...HEADER,
  ...TYPES,
  ...[0x03, 0x02, 0x01, 0x00],
  ...[0x08, 0x01, 0x00],
  ...[0x0a, 0x05, 0x01, 0x03, 0x00, 0x00, 0x0b],
]);
const NOT_WASM = new Uint8Array([1, 2, 3]);
const PAGE = "<!doctype html><title>Not found</title>";

const FROM = "Starting Oxigraph's WebAssembly from";
const AT_ADDRESS = `${FROM} the address given failed:`;
const SEE_CAUSE =
  "See the cause of this error for what the platform rejected with.";
const NOT_FETCHED = `the file could not be fetched. ${SEE_CAUSE}`;
const NOT_READ = `the answer could not be read. ${SEE_CAUSE}`;
const POSSIBLY =
  "It may be a page in place of the file, an incomplete download, or a host that forbids compiling WebAssembly.";
const COPY =
  "as a file from another Oxigraph version does not. Copy web_bg.wasm from the oxigraph installed beside @canonical/ke.";
const LATER_CALLS_FAIL =
  "That may leave Oxigraph half-started, which cannot be undone, and startEngine() does not tell whether it did, so every later call fails with this error. Load the page or the worker again.";
const TAKES =
  "startEngine() takes the address of the file (a string or a URL), a Request, the bytes (an ArrayBuffer or a view of one) or a compiled WebAssembly.Module. It fetches the file itself: pass the address, not the answer of a fetch.";

/** Import a copy of `startEngine()` that has started nothing. */
const importStartEngine = async () =>
  (await import("./startEngine.js")).default;

/** Make `fetch` answer with a body, served as a type and with a status. */
const serve = (
  body: string | Uint8Array<ArrayBuffer>,
  type: string,
  status = 200,
): void => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(body, { status, headers: { "Content-Type": type } }),
  );
};

/** Make `fetch` answer with a body that fails after its first bytes. */
const answerCut = (type: string): void => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(WASM.subarray(0, 1000));
            controller.error(new Error("cut"));
          },
        }),
        { headers: { "Content-Type": type } },
      ),
  );
};

/** Make `fetch` reject. */
const refuseToFetch = (cause: Error = new TypeError("refused")): void => {
  vi.stubGlobal("fetch", () => Promise.reject(cause));
};

/**
 * Start with an input and give the error the start rejects with. The input
 * is unknown, since code without types can pass what the signature refuses.
 */
const failToStart = async (input: unknown): Promise<Error> => {
  const startEngine = await importStartEngine();
  return startEngine(input as never).then(
    () => {
      throw new Error("The engine started.");
    },
    (error: Error) => error,
  );
};

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the step of startEngine that failed", () => {
  it("says that a file whose request fails could not be fetched, and keeps the cause", async () => {
    const cause = new TypeError("refused");
    refuseToFetch(cause);

    const error = await failToStart(ADDRESS);

    expect(error.message).toBe(`${AT_ADDRESS} ${NOT_FETCHED}`);
    expect(error.cause).toBe(cause);
  });

  it.each([
    ["a page", PAGE, "text/html"],
    ["WebAssembly", WASM, "application/wasm"],
  ])(
    "gives the status of an answer of failure that holds %s",
    async (_kind, body, type) => {
      serve(body, type, 404);

      const error = await failToStart(ADDRESS);

      expect(error.message).toBe(
        `${AT_ADDRESS} the answer was not ok: its status is 404.`,
      );
      expect(error.cause).toBeUndefined();
    },
  );

  it("names no server for an answer that is an error of the network", async () => {
    vi.stubGlobal("fetch", async () => Response.error());

    const error = await failToStart(ADDRESS);

    expect(error.message).toBe(
      `${AT_ADDRESS} the answer was not ok: its status is 0.`,
    );
  });

  it.each([
    ["as it is compiled", "application/wasm"],
    ["as it is read whole", "application/octet-stream"],
  ])(
    "says that an answer that breaks off %s could not be read, and keeps the cause",
    async (_when, type) => {
      answerCut(type);

      const error = await failToStart(ADDRESS);

      expect(error.message).toBe(`${AT_ADDRESS} ${NOT_READ}`);
      expect(error.cause).toEqual(new Error("cut"));
    },
  );

  it("says that bytes that are not WebAssembly could not be compiled, and with what", async () => {
    const error = await failToStart(NOT_WASM);

    expect(error.cause).toBeInstanceOf(WebAssembly.CompileError);
    expect(error.message).toBe(
      `${FROM} the bytes given failed: it could not be compiled as WebAssembly (${error.cause}). ${POSSIBLY}`,
    );
  });

  it.each([
    ["a page served as WebAssembly", PAGE, "application/wasm"],
    ["a page served as a page, with success", PAGE, "text/html"],
    [
      "half of the file, compiled as it arrives",
      WASM.subarray(0, WASM.length / 2),
      "application/wasm",
    ],
    [
      "half of the file, read whole",
      WASM.subarray(0, WASM.length / 2),
      "application/octet-stream",
    ],
  ])(
    "says that %s could not be compiled, and with what",
    async (_kind, body, type) => {
      serve(body, type);

      const error = await failToStart(new URL(ADDRESS));

      expect(error.cause).toBeInstanceOf(WebAssembly.CompileError);
      expect(error.message).toBe(
        `${AT_ADDRESS} it could not be compiled as WebAssembly (${error.cause}). ${POSSIBLY}`,
      );
    },
  );

  it.each([
    ["bytes", OTHER_VERSION, "the bytes given"],
    [
      "a compiled module",
      new WebAssembly.Module(OTHER_VERSION),
      "the module given",
    ],
  ])(
    "says that %s of another Oxigraph version do not match, and what to copy",
    async (_kind, input, given) => {
      const error = await failToStart(input);

      expect(error.cause).toBeInstanceOf(WebAssembly.LinkError);
      expect(error.message).toBe(
        `${FROM} ${given} failed: it does not match the JavaScript that starts it (${error.cause}), ${COPY}`,
      );
    },
  );

  it("says that a file served from an address does not match", async () => {
    serve(OTHER_VERSION, "application/wasm");

    const error = await failToStart(ADDRESS);

    expect(error.cause).toBeInstanceOf(WebAssembly.LinkError);
    expect(error.message).toBe(
      `${AT_ADDRESS} it does not match the JavaScript that starts it (${error.cause}), ${COPY}`,
    );
  });

  it.each([
    ["exports nothing", EMPTY],
    ["traps as it is instantiated", TRAPS],
  ])(
    "says that Oxigraph could not start a module that %s, with what, and that later calls fail",
    async (_kind, bytes) => {
      const error = await failToStart(bytes);

      expect(error.cause).toBeInstanceOf(Error);
      expect(error.cause).not.toBeInstanceOf(WebAssembly.LinkError);
      expect(error.message).toBe(
        `${FROM} the bytes given failed: Oxigraph could not start it (${error.cause}). ${LATER_CALLS_FAIL}`,
      );
    },
  );

  it("says the same of a file served from an address, not that it could not be fetched", async () => {
    serve(TRAPS, "application/wasm");

    const error = await failToStart(ADDRESS);

    expect(error.message).toBe(
      `${AT_ADDRESS} Oxigraph could not start it (${error.cause}). ${LATER_CALLS_FAIL}`,
    );
  });

  it.each([
    ["a Response", () => new Response(WASM)],
    ["the promise of one", () => Promise.resolve(new Response(WASM))],
    ["nothing", () => undefined],
    ["null", () => null],
    ["a number", () => 3],
    ["an object", () => ({ module_or_path: WASM })],
  ])(
    "says what it takes when code without types passes %s",
    async (_kind, make) => {
      const error = await failToStart(make());

      expect(error.message).toBe(`${FROM} what was given failed: ${TAKES}`);
      expect(error.cause).toBeUndefined();
    },
  );
});

describe("the address in the message of startEngine", () => {
  // The platform's own fetch rejects each of these without a request, and
  // with an error whose text can hold the address as it was given.
  it.each([
    ["https://user:secret@example.org/oxigraph.wasm?token=secret#secret"],
    [new URL("https://user:secret@example.org/oxigraph.wasm?token=secret")],
    ["/secret/oxigraph.wasm?token=secret#secret"],
    ["//user:secret@example.org/oxigraph.wasm"],
    ["///user:secret@example.org/oxigraph.wasm"],
    ["/\t/user:secret@example.org/oxigraph.wasm"],
    ["https://user:secret@example.org:99999/oxigraph.wasm?token=secret"],
    ["https:/user:secret@example.org:99999/oxigraph.wasm"],
    ["https:user:secret@example.org:99999/oxigraph.wasm"],
    ["https:///user:secret@example.org:99999/oxigraph.wasm"],
    ["blob:https://user:secret@example.org/uuid?token=secret"],
  ])(
    "holds nothing of %s when the platform's fetch rejects",
    async (address) => {
      const error = await failToStart(address);

      expect(error.message).toBe(`${AT_ADDRESS} ${NOT_FETCHED}`);
      expect(error.cause).toBeInstanceOf(TypeError);
    },
  );

  it("says of an address that holds the file, which the platform's fetch answers, only that it could not be compiled and with what", async () => {
    const error = await failToStart("data:application/wasm;base64,c2VjcmV0");

    expect(error.cause).toBeInstanceOf(WebAssembly.CompileError);
    expect(error.message).toBe(
      `${AT_ADDRESS} it could not be compiled as WebAssembly (${error.cause}). ${POSSIBLY}`,
    );
  });

  it("holds nothing of the address of a Request", async () => {
    serve(PAGE, "text/html", 404);

    const error = await failToStart(
      new Request("https://example.org/secret.wasm?token=secret#secret"),
    );

    expect(error.message).toBe(
      `${FROM} the Request given failed: the answer was not ok: its status is 404.`,
    );
  });
});

describe("startEngine given what it does not take", () => {
  it("rejects only in the call that starts the engine", async () => {
    const startEngine = await importStartEngine();
    const pending = startEngine(WASM);

    const shared = await startEngine(new Response(WASM) as never);
    const later = await startEngine(undefined as never);

    expect(shared).toBe(await pending);
    expect(later).toBe(shared);
  });
});

describe("startEngine after a start that failed", () => {
  it.each([
    ["exports nothing", EMPTY],
    ["traps as it is instantiated", TRAPS],
  ])(
    "rejects every later call with the error of a start Oxigraph failed on a module that %s",
    async (_kind, bytes) => {
      const startEngine = await importStartEngine();
      const first = await startEngine(bytes).catch((error: Error) => error);

      const later = await startEngine(WASM).catch((error: Error) => error);

      expect(first).toBeInstanceOf(Error);
      expect(later).toBe(first);
    },
  );

  it.each([
    ["whose file could not be fetched", ADDRESS, refuseToFetch],
    [
      "whose file was answered with a status of failure",
      ADDRESS,
      () => serve(PAGE, "text/html", 404),
    ],
    [
      "whose file could not be read",
      ADDRESS,
      () => answerCut("application/wasm"),
    ],
    ["whose file could not be compiled", NOT_WASM, () => {}],
    ["whose file does not match", OTHER_VERSION, () => {}],
    ["that was given what it does not take", new Response(WASM), () => {}],
  ])(
    "starts with its own argument after a start %s",
    async (_stage, input, arrange) => {
      arrange();
      const startEngine = await importStartEngine();
      await expect(startEngine(input as never)).rejects.toThrow(FROM);

      const engine = await startEngine(WASM);

      const store = await createStore({ engine, sources: [{ content: DATA }] });
      expect(store.size).toBe(3);
    },
  );
});
