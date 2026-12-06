/**
 * Evaluate `pragma.config.ts` with an invalidating cache (D7).
 *
 * The project config is real TypeScript — evaluated via the runtime's native
 * dynamic import of the file's `default` export. Because evaluation is the cost,
 * the validated (JSON-serializable) result is cached under
 * `$XDG_STATE_HOME/pragma/config-cache/<key>.json`. Warm path: derive key →
 * cache hit → `JSON.parse` (sub-ms). Cold path: import → validate → write cache.
 *
 * The cache key is `sha256(path + VERSION)`, and each entry records every
 * file the evaluation loaded — the config and whatever it imports,
 * transitively, packages under `node_modules` included — with a hash of its
 * CONTENT. A hit needs every one of them byte-identical, so editing an
 * imported `./stories.ts`, or a story module installed from a package,
 * misses exactly like editing the config itself; an upgrade misses on
 * VERSION. A hit is parsed again with the same validator as a fresh
 * evaluation. The folder is 0700, entries 0600, and a symlink is never read.
 *
 * The files are recorded by a module resolve hook (`module.registerHooks`).
 * Where the runtime offers none, or the hook did not see the config's own
 * load (an embedding module runner), nothing is cached and every read
 * evaluates: slower, never stale.
 *
 * A config that reads files other than by importing them (with `fs`, say)
 * cannot be seen this way: run with {@link NO_CONFIG_CACHE_ENV} set to
 * evaluate it fresh every time.
 *
 * THE CONFIG IS THE CONSUMER'S OWN TYPESCRIPT, and this is the one place the
 * distribution executes code it did not author. `pragma` ships on a `node`
 * shebang, so that import is served by node's type STRIPPING — which erases
 * annotations and refuses syntax that would need real emit (`enum`, `namespace`,
 * parameter properties). Those are rejected with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`,
 * which {@link evaluateProjectConfig} names specifically rather than letting it
 * arrive as an anonymous load failure. The `engines` floor (node >= 24) is what
 * makes stripping default-on: every Node 24 and later release strips types by
 * default.
 */

import { createHash } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROJECT_CONFIG_FILENAME, VERSION } from "../../constants.js";
import { PragmaError } from "../error/index.js";
import { configCacheDir } from "./paths.js";
import { parseRawConfig } from "./schema.js";
import type { RawConfig } from "./types.js";

/** The cache file path for a config file. */
function cachePathFor(path: string): string {
  const key = createHash("sha256")
    .update(`${path}\u0000${VERSION}`)
    .digest("hex");
  return join(configCacheDir(), `${key}.json`);
}

/**
 * The environment variable that bypasses the cache: set (to anything but
 * empty), every read evaluates the config fresh.
 */
export const NO_CONFIG_CACHE_ENV = "PRISM_NO_CONFIG_CACHE";

/** One file an evaluation loaded, by the hash of its content. */
interface LoadedFile {
  readonly path: string;
  readonly sha256: string;
}

/** A cache entry: the validated config and the files it was evaluated from. */
interface CacheEntry {
  readonly config: RawConfig;
  readonly files: readonly LoadedFile[];
}

/** The file as it is now, or `undefined` when it is gone. */
function loaded(path: string): LoadedFile | undefined {
  try {
    return {
      path,
      sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
    };
  } catch {
    return undefined;
  }
}

/** Whether `path` exists and is a symlink. */
function isSymlink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * The cached config, when every file it was evaluated from is unchanged and
 * the config still passes the validator a fresh evaluation runs.
 */
function readCache(cachePath: string, path: string): RawConfig | undefined {
  if (process.env[NO_CONFIG_CACHE_ENV]) return undefined;
  if (isSymlink(configCacheDir()) || isSymlink(cachePath)) return undefined;
  try {
    const entry = JSON.parse(readFileSync(cachePath, "utf-8")) as CacheEntry;
    const current =
      Array.isArray(entry.files) &&
      entry.files.length > 0 &&
      entry.files.every((file) => loaded(file.path)?.sha256 === file.sha256);
    return current ? parseRawConfig(entry.config, path) : undefined;
  } catch {
    return undefined;
  }
}

/** Best-effort atomic write of the validated config to the cache. */
function writeCache(cachePath: string, entry: CacheEntry): void {
  const dir = configCacheDir();
  try {
    if (isSymlink(dir)) return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    if (isSymlink(cachePath)) rmSync(cachePath, { force: true });
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    writeFileSync(tempPath, JSON.stringify(entry), { mode: 0o600 });
    renameSync(tempPath, cachePath);
  } catch {
    // A read-only or racing cache is non-fatal — evaluation still returns.
  }
}

/** The file URLs being recorded while a config evaluates, if any. */
let recording: Set<string> | undefined;
/** Whether the resolve hook is installed. */
let hooked = false;

/** Install, once, the resolve hook that records what an evaluation loads. */
function installHook(): void {
  if (hooked) return;
  hooked = true;
  const { registerHooks } = createRequire(import.meta.url)("node:module") as {
    registerHooks?: (hooks: {
      resolve: (
        specifier: string,
        context: unknown,
        next: (specifier: string, context: unknown) => { url: string },
      ) => { url: string };
    }) => unknown;
  };
  registerHooks?.({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (recording !== undefined && result.url.startsWith("file:")) {
        recording.add(result.url.split("?")[0] as string);
      }
      return result;
    },
  });
}

/**
 * Evaluate a project config file, serving a warm cache hit when possible.
 *
 * @param path - Absolute path to `pragma.config.{ts,js}`.
 * @returns The validated raw config the file declares.
 * @throws PragmaError with code `CONFIG_ERROR` when the evaluated shape is bad.
 * @note Impure — reads the file, may import it, and writes the cache.
 */
export async function evaluateProjectConfig(path: string): Promise<RawConfig> {
  const cachePath = cachePathFor(path);
  const cached = readCache(cachePath, path);
  if (cached !== undefined) return cached;
  // A unique key per evaluation, so the import below is a fresh module.
  const key = `${Date.now()}-${process.pid}-${Math.random()}`;

  // Cache-bust the dynamic import with the key so a long-lived process (the
  // `mcp` server, which re-reads config per tool call) picks up an edited entry
  // instead of a previously imported module. Node honours the query; under Bun
  // the module cache is path-keyed and ignores it, but a fresh process always
  // re-reads, so cross-process correctness holds regardless.
  const url = `${pathToFileURL(path).href}?v=${key}`;
  // Evaluating real TypeScript can throw for reasons `parseRawConfig` never sees:
  // a syntax error, a bad import, or a top-level throw in the config module. Left
  // unwrapped, that raw throw collapses to INTERNAL_ERROR ("report this
  // issue") on EVERY command that reads config. Name it: a CONFIG_ERROR that
  // identifies the offending file and the underlying reason.
  let module: { default?: unknown };
  installHook();
  const seen = new Set<string>();
  recording = seen;
  try {
    module = (await import(url)) as { default?: unknown };
  } catch (error) {
    recording = undefined;
    if (error instanceof PragmaError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    // Node strips types rather than compiling them, so a config using syntax that
    // needs real emit fails here with a message naming neither the constraint nor
    // the fix. Say both — this is a supported config that simply must be written
    // in erasable TypeScript, and the author has no other way to learn that.
    const { code } = (error ?? {}) as { code?: unknown };
    if (code === "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX") {
      throw PragmaError.configError(
        `Your ${PROJECT_CONFIG_FILENAME} uses TypeScript syntax that cannot be erased: ${reason}`,
        {
          recovery: {
            message: `Rewrite it in erasable TypeScript — types, interfaces and \`satisfies\` are fine; \`enum\`, \`namespace\` and constructor parameter properties are not. A plain object literal with a \`default\` export always works.`,
          },
        },
      );
    }
    throw PragmaError.configError(
      `Cannot load project config ${path}: ${reason}`,
      {
        recovery: {
          message: `Fix the error in your ${PROJECT_CONFIG_FILENAME} (it must evaluate to a default export), then try again.`,
        },
      },
    );
  }
  recording = undefined;
  const config = parseRawConfig(module.default, path);
  // Cache only when the hook saw the config's own load; otherwise it cannot
  // have seen what the config imports either.
  if (seen.has(pathToFileURL(path).href)) {
    const files = [...seen]
      .map((url) => loaded(fileURLToPath(url)))
      .filter((file): file is LoadedFile => file !== undefined);
    writeCache(cachePath, { config, files });
  }
  return config;
}
