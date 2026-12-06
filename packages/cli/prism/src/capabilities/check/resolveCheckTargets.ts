import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { normalize, parse, resolve } from "node:path";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import { assertInsideWorkspace } from "../shared/index.js";
import type { CheckTargets } from "./types.js";

/** The user's home folder, real, or undefined when it cannot be resolved. */
function resolveHome(): string | undefined {
  try {
    return realpathSync(homedir());
  } catch {
    return undefined;
  }
}

/** A refusal of one named path, with the recovery a person can act on. */
const refuse = (field: string, value: string, message: string): PragmaError =>
  PragmaError.invalidInput(field, value, { recovery: { message } });

/**
 * Resolve the paths a declared check was named, before anything is read: the
 * workspace is the working directory (over MCP, the server's), and it may not
 * be the filesystem root or the user's home folder itself (a project inside
 * either is fine). Each path must stay inside it (a link included),
 * must exist, and must be a folder or a regular file with one of the
 * declared endings. A refusal is a usage error, so the command exits 2, as
 * for any misuse. The paths returned are real; the files are read later, each
 * verified again when it is opened.
 *
 * @param declaration - The check, as the distribution declares it.
 * @param value - The paths: one or many, as the CLI or an MCP call gives them.
 * @param cwd - The working directory.
 * @returns The workspace and the named paths.
 * @throws PragmaError INVALID_INPUT for no path, the filesystem root as the
 *   workspace, or a path refused above.
 * @note Impure — resolves and inspects paths.
 */
export default function resolveCheckTargets(
  declaration: CheckDeclaration,
  value: unknown,
  cwd: string,
): CheckTargets {
  const { name: field, endings } = declaration.paths;
  const paths = [value ?? []].flat().map(String);
  if (paths.length === 0) {
    throw new PragmaError({
      code: "INVALID_INPUT",
      message: `check ${declaration.name} needs at least one ${field}.`,
      recovery: { message: "Name at least one file or folder." },
    });
  }
  const root = realpathSync(cwd);
  if (parse(root).root === root || root === resolveHome()) {
    throw new PragmaError({
      code: "INVALID_INPUT",
      message: `check ${declaration.name} will not read the whole filesystem or a whole home folder: the workspace is "${root}".`,
      recovery: { message: "Run it from inside a project folder." },
    });
  }
  const targets = paths.map((path) => {
    assertInsideWorkspace(field, path, root);
    let real: string;
    try {
      real = realpathSync(resolve(root, path));
    } catch {
      throw refuse(field, path, "Name a file or folder that exists.");
    }
    // As named, without a trailing separator: `cards/` and `./cards` are `cards`.
    const named = normalize(path).replace(/(.)[/\\]+$/, "$1");
    const stats = statSync(real);
    if (stats.isDirectory()) return { path: real, folder: true, named };
    if (!stats.isFile()) {
      throw refuse(field, path, "Name a regular file or a folder.");
    }
    if (!endings.some((ending) => real.endsWith(ending))) {
      throw refuse(
        field,
        path,
        `Name a file ending in ${endings.join(" or ")}, or a folder.`,
      );
    }
    return { path: real, folder: false, named };
  });
  return { root, targets };
}
