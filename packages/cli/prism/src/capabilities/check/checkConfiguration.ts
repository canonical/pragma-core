/**
 * The first check: the project's configuration loads, and every package it
 * names is found.
 *
 * Packages are found exactly the way `sources update` finds them (a path, an
 * installed npm package, or a git ref fetched into the cache), so a package
 * this check finds is one the store can be built from. A package's
 * `prism.json` is read when it has one; one without is read with the default
 * folders and reported as a warning.
 */

import { PROJECT_CONFIG_FILENAME } from "../../constants.js";
import type { ConfigLayers } from "../../kernel/config/types.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import {
  type PackageRef,
  parsePackDeclaration,
  type ResolvedPackage,
  resolvePackage,
} from "../../kernel/runtime/refs/index.js";
import { MANIFEST_FILE, readManifest } from "./readManifest.js";
import type { CheckFinding, CheckStep } from "./types.js";

/** A package that was found: what it resolved to, and how it was declared. */
export interface FoundPackage extends ResolvedPackage {
  readonly kind: PackageRef["kind"];
}

/** What the first check hands the next ones. */
export interface ConfigurationOutcome {
  readonly step: CheckStep;
  readonly packages: readonly FoundPackage[];
  /** The configuration's own prefixes, which win over the packages'. */
  readonly prefixes: Readonly<Record<string, string>> | undefined;
}

/** A thrown value's message, without a stack. */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Load the configuration and find every package it names.
 *
 * @param runtime - The per-invocation runtime (its config loader and cwd).
 * @returns The check's outcome and the packages that were found.
 * @note Impure — reads the configuration, resolves packages (git may fetch),
 *   reads each package's manifest.
 */
export async function checkConfiguration(
  runtime: PragmaRuntime,
): Promise<ConfigurationOutcome> {
  let layers: ConfigLayers;
  try {
    layers = await runtime.loadConfig();
  } catch (error) {
    return {
      step: {
        id: "configuration",
        status: "fail",
        summary: "the configuration does not load",
        findings: [{ severity: "failure", message: messageOf(error) }],
      },
      packages: [],
      prefixes: undefined,
    };
  }

  const declarations = layers.config.packs ?? [];
  if (declarations.length === 0) {
    return {
      step: {
        id: "configuration",
        status: "fail",
        summary: "no packages are configured",
        findings: [
          {
            severity: "failure",
            message: `Name the packages to check under \`packs\` in ${PROJECT_CONFIG_FILENAME}.`,
          },
        ],
      },
      packages: [],
      prefixes: layers.config.prefixes,
    };
  }

  const findings: CheckFinding[] = [];
  const packages: FoundPackage[] = [];
  for (const declaration of declarations) {
    const name =
      typeof declaration === "string" ? declaration : declaration.name;
    try {
      const ref = parsePackDeclaration(declaration);
      const found = await resolvePackage(ref, { cwd: runtime.cwd });
      packages.push({ ...found, kind: ref.kind });
      const manifest = readManifest(found.root);
      if (manifest.kind === "absent") {
        findings.push({
          severity: "warning",
          package: found.name,
          message: `has no ${MANIFEST_FILE}; read with the default folders`,
        });
      } else {
        for (const problem of manifest.problems) {
          findings.push({
            severity: "failure",
            package: found.name,
            file: MANIFEST_FILE,
            message: problem,
          });
        }
      }
    } catch (error) {
      findings.push({
        severity: "failure",
        package: name,
        message: messageOf(error),
      });
    }
  }

  if (
    packages.length === declarations.length &&
    packages.every((found) => found.sources.length === 0)
  ) {
    findings.push({
      severity: "failure",
      message:
        "No package has definitions or data, so there is no graph to check.",
    });
  }

  const failed = findings.some((finding) => finding.severity === "failure");
  return {
    step: {
      id: "configuration",
      status: failed ? "fail" : "pass",
      summary: `${packages.length} of ${declarations.length} package(s) found`,
      findings,
    },
    packages,
    prefixes: layers.config.prefixes,
  };
}
