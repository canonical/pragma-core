/**
 * From a lock to the packages a build reads: fetch each one at its pin, check
 * it still is what the lock says, or — only where asked — move its pin.
 *
 * Every command that touches packages runs through {@link resolveLocked}:
 *
 * - `sources update` with a lock moves nothing: every package and every pack
 *   the configuration declares is read at its pin, and anything that differs
 *   from the lock — a path whose content changed, a pack the configuration
 *   added or edited, a pin missing — stops the build and names the `update`
 *   that fixes it;
 * - `add` pins the one package it brings, `remove` drops one, and both read
 *   everything else at its pin;
 * - `update` moves the pins it names, or every pin.
 *
 * Reading a package executes nothing: a path or checkout or unpacked tarball is
 * read as plain files by `files.ts`, and only its Turtle and skills are used.
 */

import { createHash } from "node:crypto";
import { existsSync, realpathSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PackDeclaration } from "../../kernel/config/types.js";
import { callRecovery, PragmaError } from "../../kernel/error/index.js";
import type { LockScope } from "../../kernel/runtime/lockState.js";
import {
  type PackageRef,
  parsePackDeclaration,
  type ResolvedPackage,
  resolvePackage,
} from "../../kernel/runtime/refs/index.js";
import { checkDependencies } from "./dependencies.js";
import {
  contentHash,
  isInside,
  type PackageContents,
  readPackage,
  turtleSources,
} from "./files.js";
import { fetchGit, type GitSource, gitPackageRoot, resolveGit } from "./git.js";
import type { LockedConfigPack, LockedPackage, Lockfile } from "./lockfile.js";
import { fetchNpm, resolveNpm } from "./npm.js";
import { type PackageSkill, packageSkills } from "./skills.js";
import {
  describeSource,
  type PackageSource,
  pathSourceDir,
  remoteUrl,
} from "./source.js";

/** A resolved package with the kind of source it came from. */
export type ResolvedWithKind = ResolvedPackage & {
  readonly kind: PackageRef["kind"] | PackageSource["kind"];
  /** The package's skills, from exactly the files it was read with. */
  readonly skills?: readonly PackageSkill[];
};

/** Which pins move. */
export type Repin = "none" | "all" | ReadonlySet<string>;

/** What {@link resolveLocked} is asked to do. */
export interface LockRequest {
  readonly scope: LockScope;
  /** The packs the configuration declares for this scope. */
  readonly configPacks: readonly PackDeclaration[];
  /** The lock as it stands (an empty one when there is none yet). */
  readonly lock: Lockfile;
  /** The names whose pins move. */
  readonly repin: Repin;
  /** The configuration packs to pin afresh when the lock has none for them. */
  readonly pinUnlockedConfig: boolean;
  /** The project directory npm packs declared by the configuration resolve from. */
  readonly cwd: string;
  readonly report?: (message: string) => void;
}

/** The outcome: the lock to write, and every package the build reads. */
export interface LockResult {
  readonly lock: Lockfile;
  readonly resolved: readonly ResolvedWithKind[];
}

/** Whether a name's pin moves. */
function moves(repin: Repin, name: string): boolean {
  return repin === "all" || (repin !== "none" && repin.has(name));
}

/** The recovery that moves a pin. */
function updateRecovery(name: string, message: string) {
  return callRecovery({ verb: "update", params: { name } }, message);
}

/**
 * The folder of a path source, which for a project must lie inside the
 * project once links are resolved, so the lock means the same on every
 * machine that checks the project out.
 */
function pathRoot(
  source: Extract<PackageSource, { kind: "path" }>,
  scope: LockScope,
): string {
  const dir = pathSourceDir(source, scope.root);
  if (!existsSync(dir)) {
    throw PragmaError.configError(`The package folder ${dir} does not exist.`);
  }
  if (
    scope.kind === "project" &&
    !isInside(realpathSync(scope.root), realpathSync(dir))
  ) {
    throw PragmaError.configError(
      `The package folder ${source.path} lies outside the project at ${scope.root}, and a lock cannot name it on another machine.`,
      {
        recovery: {
          message:
            "Copy or vendor the package into the project, or add it from git or npm.",
        },
      },
    );
  }
  return dir;
}

/** Check that what was read is the package the lock or the source names. */
function checkIdentity(
  contents: PackageContents,
  name: string,
  version: string,
  namedBy: "lock" | "npm",
): void {
  const { manifest } = contents;
  if (manifest.name !== name) {
    throw PragmaError.configError(
      `The package at ${contents.root} is named ${manifest.name} in its prism.json, and ${namedBy === "npm" ? "npm names it" : "the lock names it"} ${name}.`,
      namedBy === "lock"
        ? { recovery: updateRecovery(name, "Re-pin it from its source.") }
        : {},
    );
  }
  if (manifest.version !== version) {
    throw PragmaError.configError(
      `The package ${manifest.name} at ${contents.root} is version ${manifest.version} in its prism.json, and ${namedBy === "npm" ? "npm publishes" : "the lock says"} ${version}.`,
      namedBy === "lock"
        ? { recovery: updateRecovery(name, "Re-pin it from its source.") }
        : {},
    );
  }
}

/**
 * Refuse a `file://` repository outside the project: like a path, the lock
 * could not name it on another machine.
 */
function checkGitScope(source: GitSource, scope: LockScope): GitSource {
  const url = remoteUrl(source, scope.root);
  if (scope.kind !== "project" || !url.startsWith("file://")) {
    return { ...source, url };
  }
  const path = fileURLToPath(url);
  // A repository that is gone still names a place; a locked commit already
  // in the cache builds without it.
  const dir = existsSync(path) ? realpathSync(path) : resolve(path);
  if (!isInside(realpathSync(scope.root), dir)) {
    throw PragmaError.configError(
      `The repository ${source.url} lies outside the project at ${scope.root}, and a lock cannot name it on another machine.`,
      {
        recovery: {
          message:
            "Add it from its https:// or ssh:// URL, or vendor it into the project.",
        },
      },
    );
  }
  return { ...source, url };
}

/** The resolved form the build reads, with the package's skills. */
function toResolved(
  contents: PackageContents,
  source: PackageSource,
  resolved: string,
): ResolvedWithKind {
  return {
    name: contents.manifest.name,
    source: describeSource(source),
    resolved,
    root: contents.root,
    sources: turtleSources(contents),
    stories: [],
    kind: source.kind,
    skills: packageSkills(contents),
  };
}

/**
 * Pin a source afresh: fetch what it asks for now and read it.
 *
 * @param source - The source.
 * @param scope - The lock's scope.
 * @returns The package's name, its new lock entry and what was read.
 * @note Impure — network for git and npm, reads the filesystem.
 */
export async function pinSource(
  source: PackageSource,
  scope: LockScope,
): Promise<{ entry: LockedPackage; resolved: ResolvedWithKind }> {
  const common = (contents: PackageContents) => ({
    version: contents.manifest.version,
    dependencies: contents.manifest.dependencies,
    contentHash: contentHash(contents.files),
  });
  switch (source.kind) {
    case "path": {
      const contents = readPackage(pathRoot(source, scope));
      const entry = { ...common(contents), source };
      return {
        entry,
        resolved: toResolved(contents, source, entry.contentHash),
      };
    }
    case "git": {
      const remote = checkGitScope(source, scope);
      const { commit, dir } = resolveGit(remote);
      const contents = readPackage(gitPackageRoot(remote, dir));
      return {
        entry: { ...common(contents), source, commit },
        resolved: toResolved(contents, source, commit),
      };
    }
    case "npm": {
      const pin = await resolveNpm(source.name, source.range);
      const contents = readPackage(await fetchNpm(source.name, pin));
      checkIdentity(contents, source.name, pin.version, "npm");
      return {
        entry: {
          ...common(contents),
          source,
          tarball: pin.tarball,
          integrity: pin.integrity,
        },
        resolved: toResolved(contents, source, pin.version),
      };
    }
  }
}

/**
 * Read a locked package at its pin, refusing anything that differs — for
 * every kind, the content hash of what was read must be the one locked, so a
 * cached checkout or tarball someone edited is caught as surely as a folder.
 *
 * @param name - Its name in the lock.
 * @param entry - Its lock entry.
 * @param scope - The lock's scope.
 * @returns What the build reads.
 * @note Impure — may use the network for a pin not yet in the cache.
 */
export async function readLocked(
  name: string,
  entry: LockedPackage,
  scope: LockScope,
): Promise<ResolvedWithKind> {
  // Fetch (or take from the cache) and read. A cached copy is a folder
  // anyone can edit, so one whose content is not the pinned content is
  // discarded and fetched again, once, before anything is refused.
  const read = async (): Promise<{
    contents: PackageContents;
    cache?: string;
    resolved: string;
  }> => {
    if ("commit" in entry) {
      const remote = checkGitScope(entry.source, scope);
      const checkout = fetchGit(remote, entry.commit);
      return {
        contents: readPackage(gitPackageRoot(remote, checkout)),
        cache: checkout,
        resolved: entry.commit,
      };
    }
    if ("integrity" in entry) {
      const folder = await fetchNpm(entry.source.name, {
        version: entry.version,
        tarball: entry.tarball,
        integrity: entry.integrity,
      });
      return {
        contents: readPackage(folder),
        cache: folder,
        resolved: entry.version,
      };
    }
    return {
      contents: readPackage(pathRoot(entry.source, scope)),
      resolved: entry.contentHash,
    };
  };
  let result = await read();
  if (
    contentHash(result.contents.files) !== entry.contentHash &&
    result.cache !== undefined
  ) {
    try {
      rmSync(result.cache, { recursive: true, force: true });
    } catch (error) {
      throw PragmaError.configError(
        `The cached copy of ${name} at ${result.cache} no longer has its pinned content, and it cannot be deleted: ${(error as Error).message}`,
        {
          recovery: {
            message: `Make ${result.cache} writable or delete it yourself, then build again.`,
          },
        },
      );
    }
    result = await read();
  }
  const { contents, resolved } = result;
  if (contentHash(contents.files) !== entry.contentHash) {
    throw PragmaError.configError(
      entry.source.kind === "path"
        ? `The package ${name} at ${entry.source.path} has changed since it was locked.`
        : `The source of ${name} now serves content other than what the lock pins, even fetched afresh.`,
      {
        recovery: updateRecovery(
          name,
          entry.source.kind === "path"
            ? "Pin its new content, or restore the files the lock names."
            : "Pin what the source serves now, after checking why it changed.",
        ),
      },
    );
  }
  checkIdentity(contents, name, entry.version, "lock");
  const declared = JSON.stringify(
    Object.entries(contents.manifest.dependencies).sort(),
  );
  const locked = JSON.stringify(Object.entries(entry.dependencies).sort());
  if (declared !== locked) {
    throw PragmaError.configError(
      `The dependencies of ${name} in the lock differ from its manifest.`,
      { recovery: updateRecovery(name, "Re-pin it from its source.") },
    );
  }
  return toResolved(contents, entry.source, resolved);
}

/** The hash of what a configuration pack contributed: its Turtle and stories. */
function packHash(pkg: ResolvedPackage): string {
  const hash = createHash("sha256");
  const entries = [...pkg.sources, ...pkg.stories].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  for (const entry of entries) {
    hash.update(
      `${entry.path}\0${createHash("sha256").update(entry.content).digest("hex")}\n`,
    );
  }
  return `sha256-${hash.digest("hex")}`;
}

/**
 * Resolve the packs the configuration declares against their pins.
 *
 * @returns The resolved packs and their pins, by name.
 * @note Impure — git and the filesystem.
 */
async function resolveConfigPacks(request: LockRequest): Promise<{
  resolved: ResolvedWithKind[];
  pins: Record<string, LockedConfigPack>;
}> {
  const { lock, repin, report } = request;
  const resolved: ResolvedWithKind[] = [];
  const pins: Record<string, LockedConfigPack> = {};
  const declared = new Set<string>();
  for (const declaration of request.configPacks) {
    const ref = parsePackDeclaration(declaration);
    declared.add(ref.pkg);
    const pin = lock.configPacks[ref.pkg];
    const fresh =
      moves(repin, ref.pkg) || (pin === undefined && request.pinUnlockedConfig);
    if (!fresh && (pin === undefined || pin.source !== ref.source)) {
      throw PragmaError.configError(
        pin === undefined
          ? `The configuration declares the pack ${ref.pkg}, which the lock does not pin.`
          : `The configuration declares the pack ${ref.pkg} from ${ref.source}, and the lock pins it from ${pin.source}.`,
        {
          recovery: updateRecovery(
            ref.pkg,
            "Pin the pack as the configuration declares it.",
          ),
        },
      );
    }
    report?.(`Reading pack ${ref.pkg}`);
    const at =
      !fresh && ref.kind === "git" && pin?.commit !== undefined
        ? { ...ref, ref: pin.commit }
        : ref;
    const pkg = await resolvePackage(at, { cwd: request.cwd });
    const hash = packHash(pkg);
    if (!fresh && pin !== undefined && hash !== pin.contentHash) {
      throw PragmaError.configError(
        `The pack ${ref.pkg} no longer has the content the lock pins.`,
        { recovery: updateRecovery(ref.pkg, "Pin its new content.") },
      );
    }
    pins[ref.pkg] = {
      source: ref.source,
      ...(ref.kind === "git" ? { commit: pkg.resolved } : {}),
      contentHash: hash,
    };
    resolved.push({ ...pkg, kind: ref.kind });
  }
  for (const name of Object.keys(lock.configPacks)) {
    if (!declared.has(name) && !moves(repin, name) && repin !== "all") {
      throw PragmaError.configError(
        `The lock pins the pack ${name}, which the configuration no longer declares.`,
        {
          recovery: updateRecovery(name, "Drop its pin from the lock."),
        },
      );
    }
  }
  return { resolved, pins };
}

/**
 * Resolve a whole scope against its lock.
 *
 * @param request - The scope, its configuration packs, the lock, and which
 *   pins move.
 * @returns The lock to write and every package the build reads, configuration
 *   packs first.
 * @throws PragmaError CONFIG_ERROR on anything that differs from the lock and
 *   is not asked to move, and when the packages do not fit together.
 * @note Impure — network, git and the filesystem.
 */
export async function resolveLocked(request: LockRequest): Promise<LockResult> {
  const { lock, repin, scope, report } = request;
  const config = await resolveConfigPacks(request);
  const configNames = new Set(config.resolved.map((pkg) => pkg.name));
  const packages: Record<string, LockedPackage> = {};
  const resolved: ResolvedWithKind[] = [];
  for (const [name, entry] of Object.entries(lock.packages)) {
    if (configNames.has(name)) {
      throw PragmaError.configError(
        `The lock adds a package named ${name}, and the configuration declares a pack of that name.`,
      );
    }
    if (moves(repin, name)) {
      report?.(`Updating ${name} from ${describeSource(entry.source)}`);
      const fresh = await pinSource(entry.source, scope);
      if (fresh.resolved.name !== name) {
        throw PragmaError.configError(
          `${describeSource(entry.source)} now holds the package ${fresh.resolved.name}, not ${name}.`,
        );
      }
      packages[name] = fresh.entry;
      resolved.push(fresh.resolved);
    } else {
      report?.(`Reading ${name}`);
      packages[name] = entry;
      resolved.push(await readLocked(name, entry, scope));
    }
  }
  checkDependencies(
    Object.entries(packages).map(([name, entry]) => ({
      name,
      version: entry.version,
      dependencies: entry.dependencies,
    })),
  );
  return {
    lock: {
      lockfileVersion: lock.lockfileVersion,
      packages,
      configPacks: config.pins,
    },
    resolved: [...config.resolved, ...resolved],
  };
}
