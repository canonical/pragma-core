/**
 * Run bodies of `add`, `remove`, `update` and `init`, loaded only when one of
 * them runs.
 */

import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { $, gen, mkdir, type Task, writeFile } from "@canonical/task";
import { callRecovery, PragmaError } from "../../kernel/error/index.js";
import { readLockText } from "../../kernel/runtime/lockState.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import type { AddParams } from "./add.verb.js";
import { EMPTY_LOCK, parseLock } from "./lockfile.js";
import {
  FOLDER_KEYS,
  isPackageName,
  MANIFEST_FILE,
  manifestTemplate,
} from "./manifest.js";
import { buildLockTask, targetScope } from "./runLock.js";
import { parseSource } from "./source.js";
import type { InitData, PackagesData } from "./types.js";

/** `add`: pin one new package. */
export async function runAdd(
  params: AddParams,
  runtime: PragmaRuntime,
): Promise<Task<PackagesData>> {
  const layers = await runtime.loadConfig();
  const scope = targetScope(layers, runtime.cwd, params.global === true);
  const source = parseSource(
    params.source,
    {
      ...(params.tag === undefined ? {} : { tag: params.tag }),
      ...(params.branch === undefined ? {} : { branch: params.branch }),
      ...(params.rev === undefined ? {} : { rev: params.rev }),
      ...(params.subpath === undefined ? {} : { subpath: params.subpath }),
    },
    scope.kind === "project" ? scope.root : undefined,
    runtime.cwd,
  );
  return buildLockTask(runtime, { scope, mode: { kind: "add", source } });
}

/** `remove`: drop one added package. */
export async function runRemove(
  params: { name: string; global?: boolean },
  runtime: PragmaRuntime,
): Promise<Task<PackagesData>> {
  const layers = await runtime.loadConfig();
  const scope = targetScope(layers, runtime.cwd, params.global === true);
  return buildLockTask(runtime, {
    scope,
    mode: { kind: "remove", name: params.name },
  });
}

/** `update`: move one pin, or every pin with `--all`. */
export async function runUpdatePins(
  params: { name?: string; all?: boolean; global?: boolean },
  runtime: PragmaRuntime,
): Promise<Task<PackagesData>> {
  const layers = await runtime.loadConfig();
  const scope = targetScope(layers, runtime.cwd, params.global === true);
  if (params.name !== undefined && params.all === true) {
    throw PragmaError.invalidInput("arguments", "--all with a name", {
      recovery: { message: "Name one package, or pass --all, not both." },
    });
  }
  if (params.name === undefined && params.all !== true) {
    const text = readLockText(scope.lockPath);
    const lock =
      text === undefined ? EMPTY_LOCK : parseLock(text, scope.lockPath);
    const names = [
      ...Object.keys(lock.packages),
      ...Object.keys(lock.configPacks),
    ].sort();
    throw PragmaError.configError(
      `update with no name moves every pin${names.length === 0 ? "" : `: ${names.join(", ")}`}. Pass --all to move them all, or name one.`,
      {
        recovery: callRecovery(
          { verb: "sources update" },
          "To build from a lock someone else changed, build from it instead: that moves nothing.",
        ),
      },
    );
  }
  return buildLockTask(runtime, {
    scope,
    mode: {
      kind: "update",
      ...(params.name === undefined ? {} : { name: params.name }),
    },
  });
}

/** `init`: write a manifest and the three folders. */
export async function runInit(
  params: { dir?: string; name?: string },
  runtime: PragmaRuntime,
): Promise<Task<InitData>> {
  const dir = resolve(runtime.cwd, params.dir ?? ".");
  const name = params.name ?? basename(dir);
  if (!isPackageName(name)) {
    throw PragmaError.invalidInput("package name", name, {
      recovery: {
        message:
          'Pass --name with lowercase letters, digits, ".", "_" and "-", optionally under one "@scope/".',
      },
    });
  }
  if (existsSync(join(dir, MANIFEST_FILE))) {
    throw PragmaError.configError(`${dir} already has a ${MANIFEST_FILE}.`);
  }
  const created = [MANIFEST_FILE, ...FOLDER_KEYS.map((key) => `${key}/`)];
  return gen(function* () {
    yield* $(mkdir(dir, true));
    yield* $(writeFile(join(dir, MANIFEST_FILE), manifestTemplate(name)));
    for (const key of FOLDER_KEYS) yield* $(mkdir(join(dir, key), true));
    return { dir, name, created };
  });
}
