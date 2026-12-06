import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  type CheckDeclaration,
  type DistributionPackage,
  packageRoot,
} from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import readImportEntry from "./readImportEntry.js";

/** The refusal of a checker the distribution names but cannot be resolved. */
const refuse = (declaration: CheckDeclaration, why: string): PragmaError =>
  new PragmaError({
    code: "CONFIG_ERROR",
    message: `check ${declaration.name} cannot load its checker: ${why}.`,
  });

/**
 * Resolve the module a declared check's checker is in, the way an import
 * written in the distribution's own file would be: a path beside that file
 * (`./`), which must stay beside it, or a package the distribution's package
 * lists in its `dependencies`, found from that file and entered through its
 * `import` entry. Nothing a project or a package declares is consulted.
 *
 * @param declaration - The check, as the distribution declares it.
 * @param distribution - The distribution's package (its `url` is its file).
 * @param root - The distribution package's root, whose manifest lists its
 *   dependencies.
 * @returns The module's URL, for the worker to import.
 * @throws PragmaError CONFIG_ERROR when the module is not one of those.
 * @note Impure — reads `package.json` files.
 */
export default function resolveCheckerModule(
  declaration: CheckDeclaration,
  distribution: DistributionPackage,
  root: string | undefined = packageRoot(),
): string {
  const { module } = declaration.checker;
  const base = dirname(fileURLToPath(distribution.url));
  if (module.startsWith("./")) {
    const path = resolve(base, module);
    if (!path.startsWith(`${base}${sep}`)) {
      throw refuse(declaration, `"${module}" leaves the distribution's folder`);
    }
    return pathToFileURL(path).href;
  }
  const dependencies =
    root === undefined
      ? {}
      : ((
          JSON.parse(readFileSync(join(root, "package.json"), "utf-8")) as {
            dependencies?: Record<string, string>;
          }
        ).dependencies ?? {});
  if (!(module in dependencies)) {
    throw refuse(
      declaration,
      `"${module}" is not a dependency of ${distribution.name}`,
    );
  }
  // Read off the namespace: a runtime without it (Bun) cannot resolve a
  // package this way, and says so rather than failing to load at all.
  const { findPackageJSON } = nodeModule as Partial<typeof nodeModule>;
  /* v8 ignore next 3 -- runtime detection: Node, which the suite runs on, has it */
  if (findPackageJSON === undefined) {
    throw refuse(declaration, "this runtime cannot find installed packages");
  }
  let manifestPath: string | undefined;
  try {
    manifestPath = findPackageJSON(module, distribution.url);
  } catch {
    manifestPath = undefined;
  }
  if (manifestPath === undefined) {
    throw refuse(declaration, `"${module}" is not installed`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as Record<
    string,
    unknown
  >;
  return pathToFileURL(join(dirname(manifestPath), readImportEntry(manifest)))
    .href;
}
