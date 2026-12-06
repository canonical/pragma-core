/**
 * The `paths` row: every file and folder this run reads or writes, with the
 * step of the lookup order (`kernel/baseDirs.ts`) that chose each base folder.
 * Always `pass` — it reports, it does not judge.
 */

import { existsSync } from "node:fs";
import { type BaseDirKind, baseDir } from "../../../kernel/baseDirs.js";
import {
  configCacheDir,
  globalConfigPath,
} from "../../../kernel/config/paths.js";
import {
  globalLockScope,
  lockScopeFor,
} from "../../../kernel/runtime/lockState.js";
import {
  checkoutsCacheDir,
  lockRecordPath,
  npmCacheDir,
  packsCacheDir,
  refsCacheDir,
} from "../../../kernel/runtime/paths.js";
import type { PragmaRuntime } from "../../../kernel/runtime/types.js";
import { installedSkillsDir } from "../../skill/discover.js";
import type { CheckItem, CheckResult } from "../types.js";

/** One row: a label, the path, and whether it exists. */
function row(label: string, path: string, note?: string): CheckItem {
  const state = existsSync(path) ? "" : " (absent)";
  return {
    label,
    detail: `${path}${state}${note === undefined ? "" : ` — ${note}`}`,
  };
}

/** The four base folders, each with what chose it. */
function bases(): CheckItem[] {
  return (["config", "data", "state", "cache"] as const).map(
    (kind: BaseDirKind) => {
      const dir = baseDir(kind);
      return row(`${kind} folder`, dir.path, `from ${dir.from}`);
    },
  );
}

/**
 * Report every path this run uses.
 *
 * @param rt - The per-invocation runtime.
 * @returns The `paths` check.
 * @note Impure — reads the environment, the configuration and the filesystem.
 */
export async function checkPaths(rt: PragmaRuntime): Promise<CheckResult> {
  const layers = await rt.loadConfig();
  const scope = lockScopeFor(layers.project.path, rt.cwd);
  const global = globalLockScope();
  const items: CheckItem[] = [
    ...bases(),
    row("global config", globalConfigPath()),
    layers.project.path === undefined
      ? { label: "project config", detail: "none here or above" }
      : row("project config", layers.project.path),
    ...(scope.kind === "project" ? [row("project lock", scope.lockPath)] : []),
    row("global lock", global.lockPath),
    row("config cache", configCacheDir()),
    row("pack cache", packsCacheDir()),
    row("pack pointer", scope.pointerPath),
    row("lock record", lockRecordPath(scope.pointerPath)),
    row("git refs", refsCacheDir()),
    row("git checkouts", checkoutsCacheDir()),
    row("npm tarballs", npmCacheDir()),
    row("installed skills", installedSkillsDir()),
  ];
  return {
    name: "paths",
    status: "pass",
    detail: `reads ${scope.kind === "project" ? "this project's" : "the global"} packages`,
    items,
  };
}
