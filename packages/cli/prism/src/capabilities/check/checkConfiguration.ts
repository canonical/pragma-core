/**
 * The first check: the project's configuration loads, and every package it
 * names is found, read exactly as a build reads it.
 *
 * With a lock (`prism.lock`), the packages are resolved the way `sources
 * update` builds from it, moving no pin (`resolveLocked`): anything that
 * differs from the lock is a failure that names the `update` fixing it, and
 * an added package is read through its manifest and its file set
 * (`readPackage`). Without one, the packs the configuration declares are
 * found the way `sources update` finds them. A package's `prism.json` is read
 * with the package commands' own parser (`readPackageManifest`); one without
 * it is a warning. A pack the configuration declares is read from
 * `definitions/` and `data/` whatever its manifest says, so a manifest naming
 * other folders is a failure: those files would never load.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { BIN_NAME, PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { ConfigLayers } from "../../kernel/config/types.js";
import { PragmaError } from "../../kernel/error/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import { readLockText } from "../../kernel/runtime/lockState.js";
import {
  type PackageRef,
  parsePackDeclaration,
  type ResolvedPackage,
  resolvePackage,
} from "../../kernel/runtime/refs/index.js";
import { readPackageManifest } from "../packages/files.js";
import { resolveLocked } from "../packages/install.js";
import { EMPTY_LOCK, parseLock } from "../packages/lockfile.js";
import { MANIFEST_FILE } from "../packages/manifest.js";
import { activeLockScope } from "../packages/runLock.js";
import type { CheckFinding, CheckStep } from "./types.js";

/** A package that was found: what a build reads, and where its folders are. */
export interface FoundPackage extends ResolvedPackage {
  readonly kind: string;
  /** The folders its Turtle is read from, relative to its root. */
  readonly folders: { readonly definitions: string; readonly data: string };
}

/** What the first check hands the next ones. */
export interface ConfigurationOutcome {
  readonly step: CheckStep;
  readonly packages: readonly FoundPackage[];
  /** The configuration's own prefixes, which win over the packages'. */
  readonly prefixes: Readonly<Record<string, string>> | undefined;
}

/** The folders a pack the configuration declares is read from. */
const CONFIG_FOLDERS = { definitions: "definitions", data: "data" } as const;

/** A thrown value's message, without a stack. */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A failed first check, with the rest of its outcome empty. */
const failed = (
  summary: string,
  message: string,
  prefixes?: Readonly<Record<string, string>>,
): ConfigurationOutcome => ({
  step: {
    id: "configuration",
    status: "fail",
    summary,
    findings: [{ severity: "failure", message }],
  },
  packages: [],
  prefixes,
});

/** The packages the build reads, with the lock when there is one. */
async function resolveAll(
  layers: ConfigLayers,
  cwd: string,
  findings: CheckFinding[],
): Promise<{
  resolved: (ResolvedPackage & { kind: string })[];
  locked: boolean;
}> {
  const declarations = layers.config.packs ?? [];
  const scope = activeLockScope(layers, cwd);
  if (scope !== undefined) {
    const text = readLockText(scope.lockPath);
    const lock =
      text === undefined ? EMPTY_LOCK : parseLock(text, scope.lockPath);
    const result = await resolveLocked({
      scope,
      configPacks: declarations,
      lock,
      repin: "none",
      pinUnlockedConfig: false,
      cwd,
    });
    return { resolved: [...result.resolved], locked: true };
  }
  const resolved: (ResolvedPackage & { kind: PackageRef["kind"] })[] = [];
  for (const declaration of declarations) {
    const name =
      typeof declaration === "string" ? declaration : declaration.name;
    try {
      const ref = parsePackDeclaration(declaration);
      resolved.push({
        ...(await resolvePackage(ref, { cwd })),
        kind: ref.kind,
      });
    } catch (error) {
      findings.push({
        severity: "failure",
        package: name,
        message: messageOf(error),
      });
    }
  }
  return { resolved, locked: false };
}

/**
 * Load the configuration and find every package it names.
 *
 * @param runtime - The per-invocation runtime (its config loader and cwd).
 * @returns The check's outcome and the packages that were found.
 * @note Impure — reads the configuration and the lock, resolves packages
 *   (git and npm may fetch), reads each package's manifest.
 */
export async function checkConfiguration(
  runtime: PragmaRuntime,
): Promise<ConfigurationOutcome> {
  let layers: ConfigLayers;
  try {
    layers = await runtime.loadConfig();
  } catch (error) {
    return failed("the configuration does not load", messageOf(error));
  }

  const findings: CheckFinding[] = [];
  let result: Awaited<ReturnType<typeof resolveAll>>;
  try {
    result = await resolveAll(layers, runtime.cwd, findings);
  } catch (error) {
    const recovery = error instanceof PragmaError ? error.recovery : undefined;
    const hint =
      recovery === undefined
        ? `If a source changed on purpose, run \`${BIN_NAME} update <name>\` to move its pin; otherwise restore it, then \`${BIN_NAME} sources update\`.`
        : `${recovery.message}${recovery.cli === undefined ? "" : ` (\`${recovery.cli}\`)`}`;
    return failed(
      "the packages do not match the lock",
      `${messageOf(error)} ${hint}`,
      layers.config.prefixes,
    );
  }
  if (result.resolved.length === 0 && findings.length === 0) {
    return failed(
      "no packages are configured",
      `Name the packages to check under \`packs\` in ${PROJECT_CONFIG_FILENAME}, or add one.`,
      layers.config.prefixes,
    );
  }

  const declared = new Set(
    (layers.config.packs ?? []).map((pack) =>
      typeof pack === "string" ? pack : pack.name,
    ),
  );
  const packages: FoundPackage[] = [];
  for (const found of result.resolved) {
    const fromConfig = declared.has(found.name);
    let folders: FoundPackage["folders"] = CONFIG_FOLDERS;
    if (!existsSync(join(found.root, MANIFEST_FILE))) {
      findings.push({
        severity: "warning",
        package: found.name,
        message: `has no ${MANIFEST_FILE}; read from definitions/ and data/`,
      });
    } else {
      try {
        const manifest = readPackageManifest(found.root);
        if (!fromConfig) {
          folders = { definitions: manifest.definitions, data: manifest.data };
        } else {
          for (const key of ["definitions", "data"] as const) {
            if (manifest[key] !== CONFIG_FOLDERS[key]) {
              findings.push({
                severity: "failure",
                package: found.name,
                file: MANIFEST_FILE,
                message: `names ${manifest[key]} as its ${key} folder, but a pack the configuration declares is read from ${CONFIG_FOLDERS[key]}/; add it as a package instead, so its manifest is read`,
              });
            }
          }
        }
      } catch (error) {
        findings.push({
          severity: "failure",
          package: found.name,
          file: MANIFEST_FILE,
          message: messageOf(error),
        });
      }
    }
    packages.push({ ...found, folders });
  }

  if (
    packages.length > 0 &&
    packages.every((found) => found.sources.length === 0)
  ) {
    findings.push({
      severity: "failure",
      message:
        "No package has definitions or data, so there is no graph to check.",
    });
  }

  const declaredCount =
    declared.size +
    (result.locked ? packages.filter((p) => !declared.has(p.name)).length : 0);
  return {
    step: {
      id: "configuration",
      status: findings.some((f) => f.severity === "failure") ? "fail" : "pass",
      summary: `${packages.length} of ${Math.max(declaredCount, packages.length)} package(s) found${result.locked ? ", at the versions the lock pins" : ""}`,
      findings,
    },
    packages,
    prefixes: layers.config.prefixes,
  };
}
