/**
 * Run bodies of `add`, `remove`, `update` and `init`, loaded only when one of
 * them runs.
 */

import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { $, gen, mkdir, type Task, writeFile } from "@canonical/task";
import { PragmaError } from "../../kernel/error/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/types.js";
import type { AddParams } from "./add.verb.js";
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

/** `update`: move one pin, or all. */
export async function runUpdatePins(
  params: { name?: string; global?: boolean },
  runtime: PragmaRuntime,
): Promise<Task<PackagesData>> {
  const layers = await runtime.loadConfig();
  const scope = targetScope(layers, runtime.cwd, params.global === true);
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
