/**
 * Locating and reading the shipped contract shapes.
 *
 * NODE / BUN ONLY, like the contract SDL reader: it reads from the
 * filesystem through `node:fs` and resolves paths from `import.meta.url`.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_LAYOUT_PREFIX, SOURCE_LAYOUT_PREFIX } from "./constants.js";

/** Where the shapes sit below the package root. */
const SHAPES_RELATIVE_PATH = "schema/shapes.ttl";

/**
 * Resolve the contract shapes file for whichever layout `here` — the
 * directory this module was loaded from — belongs to: the source tree or
 * the published build.
 *
 * Exported for tests, which probe the build and fallback layouts this module
 * cannot occupy at test time. Deliberately absent from the package barrel.
 *
 * @note Impure: probes the filesystem with `existsSync`.
 */
export const resolveContractShapesPath = (here: string): string => {
  const sourceCandidate = resolve(
    here,
    SOURCE_LAYOUT_PREFIX,
    SHAPES_RELATIVE_PATH,
  );
  if (existsSync(sourceCandidate)) {
    return sourceCandidate;
  }
  const buildCandidate = resolve(
    here,
    BUILD_LAYOUT_PREFIX,
    SHAPES_RELATIVE_PATH,
  );
  if (existsSync(buildCandidate)) {
    return buildCandidate;
  }
  throw new Error(
    `@canonical/prism-contract: the contract shapes are missing. Looked for ${sourceCandidate} and ${buildCandidate}. An installed copy that reaches here is missing its schema/ directory.`,
  );
};

/**
 * Absolute path to the shipped contract shapes. Module-internal, like
 * {@link resolveContractShapesPath}.
 *
 * @note Impure: resolved once at module load.
 */
export const CONTRACT_SHAPES_PATH: string = resolveContractShapesPath(
  dirname(fileURLToPath(import.meta.url)),
);

/**
 * Read the shipped contract shapes as Turtle text: the SHACL shapes every
 * graph a provider serves must satisfy about the terms the contract
 * defines (its slot rules). A provider loads them as one more source of its
 * store, beside its own definitions, and validates with them.
 *
 * @note Impure: reads the filesystem on every call.
 */
export const readContractShapes = (): string =>
  readFileSync(CONTRACT_SHAPES_PATH, "utf8");
