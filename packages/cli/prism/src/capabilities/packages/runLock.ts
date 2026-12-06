/**
 * The run body shared by `add`, `remove`, `update` and a locked
 * `sources update`: read the lock, resolve the scope against it, build the
 * pack, and return the Task that writes the lock, records which lock the pack
 * was built from, points the scope at the pack and installs the skills.
 *
 * A preview (`--dry-run`, or MCP without `confirm`) touches no network: it
 * checks the arguments and names the lock it would write.
 */

import { existsSync, lstatSync, readlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  $,
  deleteFile,
  gen,
  info,
  sequence_,
  symlink,
  type Task,
  writeFile,
} from "@canonical/task";
import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import defaults from "../../kernel/config/defaults.js";
import { readGlobalConfig } from "../../kernel/config/globalConfig.js";
import type {
  ConfigLayers,
  PackDeclaration,
} from "../../kernel/config/types.js";
import { PragmaError } from "../../kernel/error/index.js";
import {
  globalLockScope,
  type LockScope,
  lockDigest,
  lockScopeFor,
  projectLockScope,
  readLockText,
  readViewPackages,
} from "../../kernel/runtime/lockState.js";
import {
  lockRecordPath,
  readPointer,
  skillRecordPath,
  skillViewsDir,
} from "../../kernel/runtime/paths.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import { buildAndPoint } from "../sources/runUpdate.js";
import { dependentsOf } from "./dependencies.js";
import { isInside } from "./files.js";
import { pinSource, type Repin, resolveLocked } from "./install.js";
import {
  EMPTY_LOCK,
  type LockedPackage,
  type Lockfile,
  parseLock,
  serializeLock,
} from "./lockfile.js";
import { checkSkillNames, configPackSkills, writeSkillView } from "./skills.js";
import type { PackageSource } from "./source.js";
import type { PackageChange, PackagesData } from "./types.js";

/** What a run does to the lock. */
export type LockMode =
  | { readonly kind: "frozen" }
  | { readonly kind: "add"; readonly source: PackageSource }
  | { readonly kind: "remove"; readonly name: string }
  | { readonly kind: "update"; readonly name?: string };

/** One run's request. */
export interface LockTaskRequest {
  readonly scope: LockScope;
  readonly mode: LockMode;
}

/**
 * The lock scope a command run here loads, when it has a lock: the project's
 * inside a project, the global one outside any.
 *
 * @param layers - The resolved configuration.
 * @param cwd - The working directory.
 * @returns The scope, or `undefined` when no lock applies.
 */
export function activeLockScope(
  layers: ConfigLayers,
  cwd: string,
): LockScope | undefined {
  const scope = lockScopeFor(layers.project.path, cwd);
  return existsSync(scope.lockPath) ? scope : undefined;
}

/**
 * The scope `add`, `remove` and `update` write: the global set with
 * `--global`, otherwise the project's.
 *
 * @throws PragmaError CONFIG_ERROR outside a project without `--global`.
 */
export function targetScope(
  layers: ConfigLayers,
  cwd: string,
  global: boolean,
): LockScope {
  if (global) return globalLockScope();
  if (layers.project.path === undefined) {
    throw PragmaError.configError(
      `No ${PROJECT_CONFIG_FILENAME} was found here or above, so there is no project to add packages to.`,
      {
        recovery: {
          message: `Create ${PROJECT_CONFIG_FILENAME} at the project root (its smallest form is \`export default {};\`), or pass --global to change the packages used outside any project.`,
        },
      },
    );
  }
  return projectLockScope(layers.project.path, cwd);
}

/** The packs the configuration declares for a scope. */
function configPacksFor(
  scope: LockScope,
  layers: ConfigLayers,
): readonly PackDeclaration[] {
  if (scope.kind === "project") return layers.config.packs ?? [];
  return readGlobalConfig().values.packs ?? defaults.packs ?? [];
}

/** A pin in one short word, for the change list. */
function pinOf(entry: LockedPackage): string {
  if ("commit" in entry) return entry.commit.slice(0, 12);
  if ("integrity" in entry) return entry.version;
  return entry.contentHash.slice(0, 19);
}

/** What moved between two locks. */
function changesBetween(before: Lockfile, after: Lockfile): PackageChange[] {
  const names = [
    ...new Set([
      ...Object.keys(before.packages),
      ...Object.keys(after.packages),
    ]),
  ].sort();
  const changes: PackageChange[] = [];
  for (const name of names) {
    const was = before.packages[name];
    const now = after.packages[name];
    const from = was === undefined ? undefined : pinOf(was);
    const to = now === undefined ? undefined : pinOf(now);
    if (from !== to) {
      changes.push({
        name,
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      });
    }
  }
  return changes;
}

/** The network-free preview: what the run would write. */
function previewTask(scope: LockScope, mode: LockMode): Task<PackagesData> {
  const what =
    mode.kind === "add"
      ? "Pin the package, check its dependencies and rebuild"
      : mode.kind === "remove"
        ? `Drop ${mode.name} and rebuild`
        : mode.kind === "update"
          ? `Move the pin${mode.name === undefined ? "s of every package" : ` of ${mode.name}`} and rebuild`
          : "Build from the lock";
  return gen(function* () {
    // Named, not written: the lock's bytes exist only once the sources are
    // fetched, and a placeholder write would preview a size it will not have.
    yield* $(info(`${what}; then write ${scope.lockPath}`));
    return {
      lockPath: scope.lockPath,
      scope: scope.kind,
      changes: [],
      contentHash: "",
      reused: false,
      packs: [],
    };
  });
}

/**
 * Build the Task for one run.
 *
 * @param runtime - The per-invocation runtime.
 * @param request - The scope and what to do to its lock.
 * @param skipInvalid - Build from the sources that parse.
 * @returns The Task that writes the lock and points the scope at the pack.
 * @note Impure — resolves and builds eagerly, unless previewing.
 */
export async function buildLockTask(
  runtime: PragmaRuntime,
  request: LockTaskRequest,
  skipInvalid = false,
): Promise<Task<PackagesData>> {
  const { scope, mode } = request;
  if (runtime.mutation?.preview && mode.kind !== "frozen") {
    return previewTask(scope, mode);
  }
  const layers = await runtime.loadConfig();
  const priorText = readLockText(scope.lockPath);
  const prior =
    priorText === undefined ? EMPTY_LOCK : parseLock(priorText, scope.lockPath);
  const configPacks = configPacksFor(scope, layers);

  let start = prior;
  let repin: Repin = "none";
  if (mode.kind === "add") {
    runtime.report?.("Pinning the new package");
    const fresh = await pinSource(mode.source, scope);
    const name = fresh.resolved.name;
    if (prior.packages[name] !== undefined) {
      throw PragmaError.configError(
        `The package ${name} is already added; use update to move its pin, or remove it first.`,
      );
    }
    start = { ...prior, packages: { ...prior.packages, [name]: fresh.entry } };
  } else if (mode.kind === "remove") {
    const { [mode.name]: removed, ...rest } = prior.packages;
    if (removed === undefined) {
      throw PragmaError.configError(
        `No package named ${mode.name} is added${Object.keys(prior.packages).length === 0 ? "" : ` (added: ${Object.keys(prior.packages).sort().join(", ")})`}.`,
      );
    }
    const dependents = dependentsOf(
      mode.name,
      Object.entries(rest).map(([name, entry]) => ({
        name,
        version: entry.version,
        dependencies: entry.dependencies,
      })),
    );
    if (dependents.length > 0) {
      throw PragmaError.configError(
        `${mode.name} cannot be removed: ${dependents.join(", ")} depend${dependents.length === 1 ? "s" : ""} on it. Remove those first.`,
      );
    }
    start = { ...prior, packages: rest };
  } else if (mode.kind === "update") {
    if (
      mode.name !== undefined &&
      prior.packages[mode.name] === undefined &&
      prior.configPacks[mode.name] === undefined &&
      !configPacks.some(
        (pack) => (typeof pack === "string" ? pack : pack.name) === mode.name,
      )
    ) {
      throw PragmaError.configError(
        `No package or pack named ${mode.name} is in this scope.`,
      );
    }
    repin = mode.name === undefined ? "all" : new Set([mode.name]);
  }

  const result = await resolveLocked({
    scope,
    configPacks,
    lock: start,
    repin,
    pinUnlockedConfig: priorText === undefined || mode.kind === "update",
    cwd: runtime.cwd,
    ...(runtime.report === undefined ? {} : { report: runtime.report }),
  });

  // The scope's skills, from exactly the files each package was read with;
  // a pack the configuration declares by the same rule. Seen only in this
  // scope, through its view; nothing is linked anywhere.
  const shipped = result.resolved
    .filter((pkg) => pkg.skills === undefined)
    .flatMap((pkg) => configPackSkills(pkg.root, pkg.name));
  const added = result.resolved.flatMap((pkg) => pkg.skills ?? []);
  checkSkillNames(shipped, added);
  // Two declared packs shipping one folder: the first declared wins, as
  // discovery's own first-seen rule does.
  const seenFolders = new Set<string>();
  const skills = [...shipped, ...added].filter((skill) => {
    if (seenFolders.has(skill.folderName)) return false;
    seenFolders.add(skill.folderName);
    return true;
  });
  const view = writeSkillView(skills);
  const viewRecord = skillRecordPath(scope.pointerPath);
  const priorView = readPointer(viewRecord);
  const unlinks = await unlinkRetiredSkills(
    runtime,
    scope,
    priorView,
    new Set(skills.map((skill) => skill.folderName)),
  );
  const writeView: Task<void> =
    view === undefined
      ? priorView === undefined
        ? sequence_([])
        : deleteFile(viewRecord, { undo: writeFile(viewRecord, priorView) })
      : writeFile(viewRecord, view, {
          undo:
            priorView === undefined
              ? deleteFile(viewRecord)
              : writeFile(viewRecord, priorView),
        });

  const text = serializeLock(result.lock);
  // A build that moves nothing leaves the lock as it is on disk, byte for
  // byte, and records the digest of THOSE bytes, which is what boot compares.
  const written =
    mode.kind === "frozen" && priorText !== undefined ? priorText : text;
  const recordPath = lockRecordPath(scope.pointerPath);
  const priorRecord = readPointer(recordPath);
  const before = gen(function* () {
    if (mode.kind !== "frozen" && text !== priorText) {
      yield* $(
        writeFile(scope.lockPath, text, {
          undo:
            priorText === undefined
              ? deleteFile(scope.lockPath)
              : writeFile(scope.lockPath, priorText),
        }),
      );
    }
    yield* $(
      writeFile(recordPath, lockDigest(written), {
        undo:
          priorRecord === undefined
            ? deleteFile(recordPath)
            : writeFile(recordPath, priorRecord),
      }),
    );
    yield* $(writeView);
    yield* $(unlinks);
  });
  if (
    Object.keys(result.lock.packages).length === 0 &&
    Object.keys(result.lock.configPacks).length === 0 &&
    priorText !== undefined
  ) {
    // Nothing is left to pin or build: the lock, its record and the pointer
    // go, and the scope is as it was before its first `add`.
    const changes = changesBetween(prior, result.lock);
    const pointer = readPointer(scope.pointerPath);
    return gen(function* () {
      yield* $(
        deleteFile(scope.lockPath, {
          undo: writeFile(scope.lockPath, priorText),
        }),
      );
      if (priorRecord !== undefined) {
        yield* $(
          deleteFile(recordPath, { undo: writeFile(recordPath, priorRecord) }),
        );
      }
      if (pointer !== undefined) {
        yield* $(
          deleteFile(scope.pointerPath, {
            undo: writeFile(scope.pointerPath, pointer),
          }),
        );
      }
      yield* $(writeView);
      yield* $(unlinks);
      return {
        lockPath: scope.lockPath,
        scope: scope.kind,
        changes,
        contentHash: "",
        reused: false,
        packs: [],
      };
    });
  }
  const task = await buildAndPoint(runtime, result.resolved, {
    pointerPath: scope.pointerPath,
    configured: result.resolved.length,
    skipInvalid,
    before,
    linkSkills: false,
  });
  const changes = changesBetween(prior, result.lock);
  return gen(function* () {
    const built = yield* $(task);
    return { ...built, lockPath: scope.lockPath, scope: scope.kind, changes };
  });
}

/**
 * Undo `setup skills` for the skills a run drops: in the scope's harness
 * folders, delete each link this program made into a skill view for a skill
 * folder the new view no longer holds. A link it does not own, or one to a
 * skill still present, is left alone.
 *
 * @param runtime - The per-invocation runtime.
 * @param scope - The scope.
 * @param priorView - The scope's view before this run, if any.
 * @param kept - The skill folders the new view holds.
 * @returns The deletions, each undone by putting the link back.
 * @note Impure — reads the harness folders.
 */
async function unlinkRetiredSkills(
  runtime: PragmaRuntime,
  scope: LockScope,
  priorView: string | undefined,
  kept: ReadonlySet<string>,
): Promise<Task<void>> {
  if (priorView === undefined) return sequence_([]);
  const retired = Object.keys(
    readViewPackages(join(skillViewsDir(), priorView)),
  ).filter((folder) => !kept.has(folder));
  if (retired.length === 0) return sequence_([]);
  const { detectSkills } = await import("../setup/operations/setupSkills.js");
  const detection = await detectSkills(
    runtime,
    scope.kind === "project" ? "project" : "global",
  );
  const views = skillViewsDir();
  const effects: Task<void>[] = [];
  for (const { dir } of detection.targets) {
    for (const folder of retired) {
      const linkPath = join(dir, folder);
      let target: string;
      try {
        if (!lstatSync(linkPath).isSymbolicLink()) continue;
        target = readlinkSync(linkPath);
      } catch {
        continue;
      }
      if (!isInside(views, resolve(dirname(linkPath), target))) continue;
      effects.push(deleteFile(linkPath, { undo: symlink(target, linkPath) }));
    }
  }
  return sequence_(effects);
}
