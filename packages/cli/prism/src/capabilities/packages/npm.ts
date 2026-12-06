/**
 * npm sources: pick a version from the registry, then fetch, verify and unpack
 * its tarball — without npm, so no lifecycle script can run.
 *
 * Nothing here installs anything. The registry's package document gives the
 * version, its tarball's URL and its `sha512` integrity; the tarball is
 * downloaded (bounded, from the registry's own origin, no redirects), checked
 * against that integrity, and unpacked by `tar.ts` into the cache, one folder
 * per integrity. A locked version already in the cache is read with no network
 * at all.
 *
 * The registry is `https://registry.npmjs.org`, or `<PREFIX>_NPM_REGISTRY`.
 * Registries that need authentication are not supported.
 */

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ENV_PREFIX } from "../../constants.js";
import { PragmaError } from "../../kernel/error/index.js";
import { npmCacheDir } from "../../kernel/runtime/paths.js";
import { maxSatisfying, parseRange, parseVersion } from "./range.js";
import { TAR_LIMITS, unpackTarball } from "./tar.js";

/** What pins an npm source. */
export interface NpmPin {
  readonly version: string;
  readonly tarball: string;
  /** The tarball's `sha512-<base64>` integrity. */
  readonly integrity: string;
}

/** The largest package document read, in bytes. */
const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;

/** How long one registry request may take. */
const TIMEOUT_MS = 30_000;

/** The default registry. */
const DEFAULT_REGISTRY = "https://registry.npmjs.org";

/** The environment variable that overrides the registry. */
export function registryVariable(): string {
  return `${ENV_PREFIX}_NPM_REGISTRY`;
}

/**
 * The registry in use, without a trailing slash: HTTPS, or plain HTTP only on
 * the loopback interface (a local test registry).
 *
 * @throws PragmaError CONFIG_ERROR for any other registry URL.
 */
export function registryUrl(): string {
  const url = (process.env[registryVariable()] ?? DEFAULT_REGISTRY).replace(
    /\/+$/,
    "",
  );
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw registryError(`${registryVariable()} "${url}" is not a URL.`);
  }
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(
    parsed.hostname,
  );
  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && loopback)
  ) {
    throw registryError(
      `The registry ${url} is not HTTPS; only a loopback registry may use plain HTTP.`,
    );
  }
  return url;
}

/** The error a registry problem raises. */
function registryError(message: string): PragmaError {
  return PragmaError.configError(message, {
    recovery: {
      message: `Check the package name, your network, and ${registryVariable()} if you use another registry. A version the lock already pins is read from the cache with no network.`,
    },
  });
}

/**
 * GET a URL, reading at most `limit` bytes.
 *
 * @note Impure — one network request.
 */
async function get(
  url: string,
  limit: number,
  accept?: string,
): Promise<Buffer> {
  let response: Response;
  try {
    response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(accept === undefined ? {} : { headers: { accept } }),
    });
  } catch (error) {
    throw registryError(`Cannot reach ${url}: ${(error as Error).message}.`);
  }
  if (!response.ok) {
    throw registryError(`${url} answered ${response.status}.`);
  }
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > limit) {
    throw registryError(
      `${url} is ${declared} bytes, over the ${limit}-byte limit.`,
    );
  }
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  if (reader === undefined) return Buffer.alloc(0);
  for (;;) {
    let next: Awaited<ReturnType<typeof reader.read>>;
    try {
      next = await reader.read();
    } catch (error) {
      throw registryError(
        `Reading ${url} stopped: ${(error as Error).message}.`,
      );
    }
    if (next.done) break;
    total += next.value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw registryError(`${url} is over the ${limit}-byte limit.`);
    }
    chunks.push(Buffer.from(next.value));
  }
  return Buffer.concat(chunks);
}

/**
 * The registry URL of a package's document (`@scope/name` → `@scope%2fname`).
 */
function documentUrl(name: string): string {
  return `${registryUrl()}/${name.replace("/", "%2f")}`;
}

/**
 * Pick the version a source asks for and read its pin from the registry.
 *
 * @param name - The npm package name.
 * @param range - A version or range, or `undefined` for the `latest` tag.
 * @returns The version, tarball URL and integrity.
 * @throws PragmaError CONFIG_ERROR when nothing matches or the registry
 *   cannot be read.
 * @note Impure — one network request.
 */
export async function resolveNpm(
  name: string,
  range: string | undefined,
): Promise<NpmPin> {
  const url = documentUrl(name);
  const body = await get(
    url,
    MAX_DOCUMENT_BYTES,
    "application/vnd.npm.install-v1+json",
  );
  let doc: {
    versions?: Record<
      string,
      { dist?: { tarball?: unknown; integrity?: unknown } }
    >;
    "dist-tags"?: Record<string, unknown>;
  };
  try {
    doc = JSON.parse(body.toString("utf-8"));
  } catch {
    throw registryError(`${url} did not answer with JSON.`);
  }
  const versions = doc.versions ?? {};
  const latest = doc["dist-tags"]?.latest;
  const version =
    range === undefined
      ? typeof latest === "string"
        ? latest
        : undefined
      : parseRange(range)?.kind === "exact"
        ? range in versions
          ? range
          : undefined
        : maxSatisfying(Object.keys(versions), range);
  if (version === undefined || parseVersion(version) === undefined) {
    throw registryError(
      `npm:${name} has no version matching ${range ?? "the latest tag"}.`,
    );
  }
  const dist = versions[version]?.dist;
  const tarball = dist?.tarball;
  const integrity = dist?.integrity;
  if (typeof integrity !== "string" || !integrity.startsWith("sha512-")) {
    throw registryError(
      `npm:${name}@${version} publishes no sha512 integrity, so its tarball cannot be verified.`,
    );
  }
  if (typeof tarball !== "string") {
    throw registryError(`npm:${name}@${version} names no tarball.`);
  }
  checkTarballOrigin(tarball);
  return { version, tarball, integrity };
}

/** Refuse a tarball URL outside the registry's own origin. */
function checkTarballOrigin(tarball: string): void {
  let origin: string;
  try {
    origin = new URL(tarball).origin;
  } catch {
    throw registryError(`The tarball URL ${tarball} is not a URL.`);
  }
  if (origin !== new URL(registryUrl()).origin) {
    throw registryError(
      `The tarball ${tarball} is not served by the registry ${registryUrl()}, so it is not fetched.`,
    );
  }
}

/** The cache folder of one integrity. */
export function npmCacheFolder(integrity: string): string {
  return join(
    npmCacheDir(),
    createHash("sha256").update(integrity).digest("hex"),
  );
}

/**
 * The unpacked folder of a pinned npm package: from the cache when it is
 * there, otherwise downloaded, verified against the pin and unpacked.
 *
 * @param name - The npm package name, for messages.
 * @param pin - The version, tarball and integrity.
 * @returns The package folder.
 * @throws PragmaError CONFIG_ERROR when the tarball does not match its
 *   integrity, or the archive is refused.
 * @note Impure — may download, writes the cache.
 */
export async function fetchNpm(name: string, pin: NpmPin): Promise<string> {
  const folder = npmCacheFolder(pin.integrity);
  if (existsSync(folder)) return folder;
  checkTarballOrigin(pin.tarball);
  const bytes = await get(pin.tarball, TAR_LIMITS.maxCompressedBytes);
  const actual = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (actual !== pin.integrity) {
    throw PragmaError.configError(
      `The tarball of npm:${name}@${pin.version} does not match its integrity ${pin.integrity}; it was not unpacked.`,
    );
  }
  mkdirSync(npmCacheDir(), { recursive: true });
  const staging = join(
    npmCacheDir(),
    `.staging-${randomBytes(8).toString("hex")}`,
  );
  mkdirSync(staging);
  try {
    unpackTarball(bytes, staging);
    renameSync(staging, folder);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    if (existsSync(folder)) return folder;
    throw error;
  }
  return folder;
}
