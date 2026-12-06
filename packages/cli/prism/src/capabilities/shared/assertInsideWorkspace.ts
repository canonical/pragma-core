import { existsSync, realpathSync } from "node:fs";
import * as path from "node:path";
import { PragmaError } from "../../kernel/error/index.js";

/** Walk up from `p` to the nearest ancestor that exists on disk. */
function nearestExisting(p: string): string {
  let current = p;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return current; // filesystem root
    current = parent;
  }
  return current;
}

/** Whether `rel` (a `path.relative` result) points at or above its base. */
const escapes = (rel: string): boolean =>
  rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

/**
 * Reject a path that would leave the workspace root (`cwd`), before anything
 * reads or writes it: an absolute path, a `..` escape, and, through
 * `realpath` on the nearest existing ancestor, a symbolic link that points
 * out of the tree. `create` jails its output paths with it, behind the
 * generators' own prompt validators, which reject absolute and `..` paths
 * but not a link; a declared check jails every path it is handed, so its
 * tool cannot read a file outside the workspace.
 *
 * @param field - The param name being jailed (for the error message).
 * @param value - The path value (skipped when absent — the caller's own safe
 *   default is used instead).
 * @param cwd - The workspace root the path must stay within.
 * @throws PragmaError INVALID_INPUT when the path escapes the workspace.
 * @note Impure — reads the filesystem (`existsSync`/`realpathSync`).
 */
export default function assertInsideWorkspace(
  field: string,
  value: unknown,
  cwd: string,
): void {
  if (typeof value !== "string" || value === "") return;

  if (path.isAbsolute(value)) {
    throw PragmaError.invalidInput(field, value, {
      recovery: { message: "Use a path relative to the current directory." },
    });
  }

  const root = path.resolve(cwd);
  const resolved = path.resolve(root, value);
  if (escapes(path.relative(root, resolved))) {
    throw PragmaError.invalidInput(field, value, {
      recovery: { message: "The path must stay inside the workspace." },
    });
  }

  // Symlink escape: the nearest existing ancestor, resolved through symlinks,
  // must still sit within the resolved workspace root.
  const realRoot = realpathSync(root);
  const realAncestor = realpathSync(nearestExisting(resolved));
  if (
    realAncestor !== realRoot &&
    escapes(path.relative(realRoot, realAncestor))
  ) {
    throw PragmaError.invalidInput(field, value, {
      recovery: { message: "The path resolves outside the workspace." },
    });
  }
}
