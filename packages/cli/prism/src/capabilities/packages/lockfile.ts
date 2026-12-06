/**
 * The lock file: one committed JSON file that pins everything a project loads,
 * so two machines with the same lock build the same graph.
 *
 * Version 1:
 *
 * ```json
 * {
 *   "lockfileVersion": 1,
 *   "packages": {
 *     "<name>": {
 *       "version": "1.2.0",
 *       "source": { "kind": "git", "url": "https://…", "tag": "v1.2.0", "subpath": "pkgs/a" },
 *       "commit": "<40 or 64 hex>",
 *       "contentHash": "sha256-<hex>",
 *       "dependencies": { "<name>": "^1.0.0" }
 *     },
 *     "<name>": {
 *       "version": "2.0.1",
 *       "source": { "kind": "npm", "name": "@scope/b", "range": "^2.0.0" },
 *       "tarball": "https://registry.npmjs.org/…/b-2.0.1.tgz",
 *       "integrity": "sha512-…",
 *       "contentHash": "sha256-<hex>",
 *       "dependencies": {}
 *     },
 *     "<name>": {
 *       "version": "0.1.0",
 *       "source": { "kind": "path", "path": "vendor/c" },
 *       "contentHash": "sha256-<hex>",
 *       "dependencies": {}
 *     }
 *   },
 *   "configPacks": {
 *     "<pack name>": { "source": "<the declaration, verbatim>", "commit": "<hex>", "contentHash": "sha256-<hex>" }
 *   }
 * }
 * ```
 *
 * `packages` are the packages `add` brought, keyed by their manifest name;
 * each carries the pin its kind needs (`commit`; `tarball` and `integrity`;
 * nothing more for a path) and the `contentHash` of its files, which every
 * build checks, plus the version and dependencies its manifest
 * declared, so dependencies are checked without fetching anything.
 * `configPacks` pins the packs the configuration declares: a git pack to its
 * commit, every pack by the hash of what it contributed.
 *
 * A lock is read strictly. An unknown key, a missing pin, a pin of the wrong
 * kind, or a value of the wrong shape is an error that says how to recover —
 * a hand edit is never half-honoured.
 */

import { PragmaError } from "../../kernel/error/index.js";
import { callRecovery } from "../../kernel/error/recovery.js";
import { isPackageName } from "./manifest.js";
import { parseRange, parseVersion } from "./range.js";
import {
  checkGitUrl,
  checkRelativeFileUrl,
  checkSubpath,
  isRelativeFileUrl,
  type PackageSource,
} from "./source.js";

/** The format this program writes and reads. */
export const LOCKFILE_VERSION = 1;

/** One package `add` brought, and its pin. */
export type LockedPackage = {
  readonly version: string;
  readonly dependencies: Readonly<Record<string, string>>;
  /**
   * The hash of the files the package brings (`files.ts`), for every kind: a
   * path's whole pin, and a check on a git checkout or an unpacked tarball,
   * which live in a cache anyone can edit.
   */
  readonly contentHash: string;
} & (
  | {
      readonly source: Extract<PackageSource, { kind: "git" }>;
      readonly commit: string;
    }
  | {
      readonly source: Extract<PackageSource, { kind: "npm" }>;
      readonly tarball: string;
      readonly integrity: string;
    }
  | {
      readonly source: Extract<PackageSource, { kind: "path" }>;
    }
);

/** The pin of one pack the configuration declares. */
export interface LockedConfigPack {
  /** The pack's declared source, verbatim (its bare name for an npm pack). */
  readonly source: string;
  /** The commit a git pack resolved to. */
  readonly commit?: string;
  /** The hash of the files the pack contributed. */
  readonly contentHash: string;
}

/** A lock file. */
export interface Lockfile {
  readonly lockfileVersion: typeof LOCKFILE_VERSION;
  readonly packages: Readonly<Record<string, LockedPackage>>;
  readonly configPacks: Readonly<Record<string, LockedConfigPack>>;
}

/** An empty lock. */
export const EMPTY_LOCK: Lockfile = {
  lockfileVersion: LOCKFILE_VERSION,
  packages: {},
  configPacks: {},
};

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const CONTENT_HASH = /^sha256-[0-9a-f]{64}$/;
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;

/** A plain JSON object, or undefined. */
function asObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Collects the problems of one read. */
class Problems {
  readonly list: string[] = [];
  add(message: string): void {
    this.list.push(message);
  }
  /** Check that an object holds only the allowed keys. */
  keys(
    where: string,
    record: Record<string, unknown>,
    allowed: readonly string[],
  ): void {
    for (const key of Object.keys(record)) {
      if (!allowed.includes(key))
        this.add(`${where} has an unknown key "${key}"`);
    }
  }
  /** A required string matching a rule, or undefined. */
  string(
    where: string,
    value: unknown,
    test?: (text: string) => boolean,
  ): string | undefined {
    if (typeof value !== "string" || (test !== undefined && !test(value))) {
      this.add(`${where} is ${value === undefined ? "missing" : "malformed"}`);
      return undefined;
    }
    return value;
  }
}

/** Read one package source. */
function readSource(
  where: string,
  raw: unknown,
  p: Problems,
): PackageSource | undefined {
  const record = asObject(raw);
  if (record === undefined) {
    p.add(`${where} must be an object`);
    return undefined;
  }
  const guard = <T>(read: () => T): T | undefined => {
    try {
      return read();
    } catch (error) {
      p.add(`${where}: ${(error as Error).message}`);
      return undefined;
    }
  };
  switch (record.kind) {
    case "path": {
      p.keys(where, record, ["kind", "path"]);
      const path = p.string(
        `${where}.path`,
        record.path,
        (s) => s.length > 0 && !s.includes("\0"),
      );
      return path === undefined ? undefined : { kind: "path", path };
    }
    case "npm": {
      p.keys(where, record, ["kind", "name", "range"]);
      const name = p.string(`${where}.name`, record.name, isPackageName);
      const range =
        record.range === undefined
          ? undefined
          : p.string(
              `${where}.range`,
              record.range,
              (s) => parseRange(s) !== undefined,
            );
      if (name === undefined) return undefined;
      return { kind: "npm", name, ...(range === undefined ? {} : { range }) };
    }
    case "git": {
      p.keys(where, record, ["kind", "url", "tag", "branch", "rev", "subpath"]);
      const raw = p.string(`${where}.url`, record.url);
      const url =
        raw === undefined
          ? undefined
          : guard(() =>
              isRelativeFileUrl(raw)
                ? checkRelativeFileUrl(raw)
                : checkGitUrl(raw),
            );
      if (url === undefined) return undefined;
      const refs = ["tag", "branch", "rev"].filter(
        (k) => record[k] !== undefined,
      );
      if (refs.length > 1)
        p.add(`${where} names more than one of tag, branch and rev`);
      const out: Record<string, string> = { kind: "git", url };
      for (const key of ["tag", "branch"] as const) {
        if (record[key] === undefined) continue;
        const value = p.string(
          `${where}.${key}`,
          record[key],
          (s) =>
            /^[A-Za-z0-9._/+-]+$/.test(s) &&
            !s.startsWith("-") &&
            !s.includes(".."),
        );
        if (value !== undefined) out[key] = value;
      }
      if (record.rev !== undefined) {
        const rev = p.string(`${where}.rev`, record.rev, (s) => COMMIT.test(s));
        if (rev !== undefined) out.rev = rev;
      }
      if (record.subpath !== undefined) {
        const subpath = p.string(`${where}.subpath`, record.subpath);
        if (subpath !== undefined) {
          const checked = guard(() => checkSubpath(subpath));
          if (checked !== undefined) out.subpath = checked;
        }
      }
      return out as unknown as PackageSource;
    }
    default:
      p.add(`${where}.kind must be "path", "git" or "npm"`);
      return undefined;
  }
}

/** Read one locked package. */
function readPackage(
  name: string,
  raw: unknown,
  p: Problems,
): LockedPackage | undefined {
  const where = `packages["${name}"]`;
  if (!isPackageName(name)) p.add(`${where} is not a package name`);
  const record = asObject(raw);
  if (record === undefined) {
    p.add(`${where} must be an object`);
    return undefined;
  }
  const version = p.string(
    `${where}.version`,
    record.version,
    (s) => parseVersion(s) !== undefined,
  );
  const source = readSource(`${where}.source`, record.source, p);
  const dependencies: Record<string, string> = {};
  const deps = asObject(record.dependencies);
  if (deps === undefined) p.add(`${where}.dependencies must be an object`);
  else {
    for (const [dep, range] of Object.entries(deps)) {
      if (!isPackageName(dep))
        p.add(`${where}.dependencies has a bad name "${dep}"`);
      const checked = p.string(
        `${where}.dependencies["${dep}"]`,
        range,
        (s) => parseRange(s) !== undefined,
      );
      if (checked !== undefined) dependencies[dep] = checked;
    }
  }
  if (version === undefined || source === undefined) return undefined;
  const base = ["version", "source", "dependencies", "contentHash"];
  const contentHash = p.string(
    `${where}.contentHash`,
    record.contentHash,
    (s) => CONTENT_HASH.test(s),
  );
  if (contentHash === undefined) return undefined;
  const common = { version, dependencies, contentHash };
  switch (source.kind) {
    case "git": {
      p.keys(where, record, [...base, "commit"]);
      const commit = p.string(`${where}.commit`, record.commit, (s) =>
        COMMIT.test(s),
      );
      return commit === undefined ? undefined : { ...common, source, commit };
    }
    case "npm": {
      p.keys(where, record, [...base, "tarball", "integrity"]);
      const tarball = p.string(`${where}.tarball`, record.tarball, (s) =>
        /^https?:\/\//.test(s),
      );
      const integrity = p.string(`${where}.integrity`, record.integrity, (s) =>
        INTEGRITY.test(s),
      );
      return tarball === undefined || integrity === undefined
        ? undefined
        : { ...common, source, tarball, integrity };
    }
    case "path": {
      p.keys(where, record, base);
      return { ...common, source };
    }
  }
}

/** Read one config pack pin. */
function readConfigPack(
  name: string,
  raw: unknown,
  p: Problems,
): LockedConfigPack | undefined {
  const where = `configPacks["${name}"]`;
  const record = asObject(raw);
  if (record === undefined) {
    p.add(`${where} must be an object`);
    return undefined;
  }
  p.keys(where, record, ["source", "commit", "contentHash"]);
  const source = p.string(
    `${where}.source`,
    record.source,
    (s) => s.length > 0,
  );
  const commit =
    record.commit === undefined
      ? undefined
      : p.string(`${where}.commit`, record.commit, (s) => COMMIT.test(s));
  const contentHash = p.string(
    `${where}.contentHash`,
    record.contentHash,
    (s) => CONTENT_HASH.test(s),
  );
  if (source === undefined || contentHash === undefined) return undefined;
  return { source, ...(commit === undefined ? {} : { commit }), contentHash };
}

/**
 * Parse and validate a lock file.
 *
 * @param text - The file's contents.
 * @param path - The file, for messages.
 * @returns The lock.
 * @throws PragmaError CONFIG_ERROR naming every problem found.
 */
export function parseLock(text: string, path: string): Lockfile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
    // JSON.parse keeps the last of two equal keys and says nothing, so a
    // hand-added second pin would win unseen: refuse it instead.
    const duplicate = duplicateKey(text);
    if (duplicate !== undefined) {
      throw lockError(path, [
        `the key ${JSON.stringify(duplicate)} appears twice in one object`,
      ]);
    }
  } catch (error) {
    if (error instanceof PragmaError) throw error;
    throw lockError(path, [
      `it is not valid JSON (${(error as Error).message})`,
    ]);
  }
  const p = new Problems();
  const record = asObject(raw);
  if (record === undefined)
    throw lockError(path, ["it must hold one JSON object"]);
  p.keys("the lock", record, ["lockfileVersion", "packages", "configPacks"]);
  if (record.lockfileVersion !== LOCKFILE_VERSION) {
    throw lockError(path, [
      `its lockfileVersion is ${JSON.stringify(record.lockfileVersion)}, and this program reads version ${LOCKFILE_VERSION}`,
    ]);
  }
  const packages: Record<string, LockedPackage> = {};
  const configPacks: Record<string, LockedConfigPack> = {};
  const rawPackages = asObject(record.packages);
  const rawConfig = asObject(record.configPacks);
  if (rawPackages === undefined) p.add('"packages" must be an object');
  if (rawConfig === undefined) p.add('"configPacks" must be an object');
  for (const [name, value] of Object.entries(rawPackages ?? {})) {
    const entry = readPackage(name, value, p);
    if (entry !== undefined) packages[name] = entry;
  }
  for (const [name, value] of Object.entries(rawConfig ?? {})) {
    const entry = readConfigPack(name, value, p);
    if (entry !== undefined) configPacks[name] = entry;
  }
  if (p.list.length > 0) throw lockError(path, p.list);
  return { lockfileVersion: LOCKFILE_VERSION, packages, configPacks };
}

/**
 * The first key that appears twice in one object of a JSON text already known
 * to parse, or `undefined`.
 */
function duplicateKey(text: string): string | undefined {
  const stack: { keys: Set<string>; expectKey: boolean }[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at] as string;
    if (char === '"') {
      let end = at + 1;
      while (text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top?.expectKey) {
        const key = JSON.parse(text.slice(at, end + 1)) as string;
        if (top.keys.has(key)) return key;
        top.keys.add(key);
        top.expectKey = false;
      }
      at = end + 1;
      continue;
    }
    if (char === "{") stack.push({ keys: new Set(), expectKey: true });
    else if (char === "[") stack.push({ keys: new Set(), expectKey: false });
    else if (char === "}" || char === "]") stack.pop();
    else if (char === ",") {
      const top = stack[stack.length - 1];
      if (top !== undefined && top.keys.size > 0) top.expectKey = true;
    }
    at += 1;
  }
  return undefined;
}

/** Sort an object's keys, for a byte-stable file. */
function sorted<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key] as T]),
  );
}

/**
 * Write a lock file's text: keys in a fixed order, packages sorted by name,
 * two-space JSON and a final newline, so the same lock is the same bytes.
 *
 * @param lock - The lock.
 * @returns The file's contents.
 */
export function serializeLock(lock: Lockfile): string {
  const packages = Object.fromEntries(
    Object.entries(sorted(lock.packages)).map(([name, entry]) => {
      const { version, source, dependencies, contentHash, ...pin } = entry;
      return [
        name,
        {
          version,
          source,
          ...pin,
          contentHash,
          dependencies: sorted(dependencies),
        },
      ];
    }),
  );
  return `${JSON.stringify(
    {
      lockfileVersion: lock.lockfileVersion,
      packages,
      configPacks: sorted(lock.configPacks),
    },
    null,
    2,
  )}\n`;
}

/** The error an unreadable lock raises. */
function lockError(path: string, problems: readonly string[]): PragmaError {
  return PragmaError.configError(
    `${path} is not a valid lock file: ${problems.join("; ")}.`,
    {
      recovery: callRecovery(
        { verb: "update" },
        "The lock is written by add, remove and update. Restore it from version control, or re-pin every package from its source.",
      ),
    },
  );
}
