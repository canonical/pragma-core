import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import {
  CHECK_BOUNDS,
  CHECK_NAME,
  EXPORT_NAME,
  MAX_TOOL_NAME,
  PACKAGE_NAME,
  RESERVED_CHECK_NAMES,
} from "./constants.js";

/** Whether `value` is a whole number from 1 to `most`. */
const isWholeUpTo = (value: unknown, most: number): boolean =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value > 0 &&
  value <= most;

/** The first problem with one declaration, as a field and what is wrong. */
function findProblem(
  declaration: CheckDeclaration,
  seen: ReadonlySet<string>,
): readonly [field: string, problem: string] | undefined {
  const { name, deadline, maxFileBytes, checker, paths } = declaration;
  if (!CHECK_NAME.test(name)) {
    return [
      "name",
      `${JSON.stringify(name)} is not lowercase words joined by hyphens`,
    ];
  }
  if (RESERVED_CHECK_NAMES.includes(name)) {
    return [
      "name",
      `${JSON.stringify(name)} is the name of the check command itself`,
    ];
  }
  if (`check_${name}`.length > MAX_TOOL_NAME) {
    return [
      "name",
      `${JSON.stringify(name)} makes a tool name longer than ${MAX_TOOL_NAME} characters`,
    ];
  }
  if (seen.has(name))
    return ["name", `${JSON.stringify(name)} is declared twice`];
  if (deadline !== undefined && !isWholeUpTo(deadline, CHECK_BOUNDS.deadline)) {
    return [
      "deadline",
      `${String(deadline)} is not a whole number of milliseconds from 1 to ${CHECK_BOUNDS.deadline}`,
    ];
  }
  if (
    maxFileBytes !== undefined &&
    !isWholeUpTo(maxFileBytes, CHECK_BOUNDS.fileBytes)
  ) {
    return [
      "maxFileBytes",
      `${String(maxFileBytes)} is not a whole number of bytes from 1 to ${CHECK_BOUNDS.fileBytes}`,
    ];
  }
  if (
    paths.endings.length === 0 ||
    paths.endings.some((ending) => ending === "")
  ) {
    return ["paths.endings", "names no ending, or an empty one"];
  }
  const { module, export: exported } = checker;
  if (!module.startsWith("./") && !PACKAGE_NAME.test(module)) {
    return [
      "checker.module",
      `${JSON.stringify(module)} is neither a package name nor a path beginning with ./`,
    ];
  }
  if (!EXPORT_NAME.test(exported)) {
    return [
      "checker.export",
      `${JSON.stringify(exported)} is not an export name`,
    ];
  }
  return undefined;
}

/**
 * Refuse a distribution whose declared checks cannot all run: a name must be
 * lowercase words joined by hyphens, not `check`, not repeated, and short
 * enough for its `check_<name>` tool; a `deadline` or `maxFileBytes` may only
 * lower the kernel's own bound; the checker must be named by a package name
 * or a `./` path and an export name. Whether that package is one the
 * distribution depends on is checked when the check runs, from its manifest.
 *
 * @param declarations - The checks, in declared order.
 * @param configFile - The file the distribution is authored in, for the message.
 * @throws PragmaError CONFIG_ERROR naming the field and what is wrong.
 */
export default function assertCheckDeclarations(
  declarations: readonly CheckDeclaration[],
  configFile: string,
): void {
  const seen = new Set<string>();
  for (const [index, declaration] of declarations.entries()) {
    const problem = findProblem(declaration, seen);
    if (problem !== undefined) {
      const [field, what] = problem;
      throw PragmaError.configError(
        `Invalid Distribution.checks[${index}].${field} in ${configFile}: ${what}.`,
        { recovery: { message: `In ${configFile}, correct that field.` } },
      );
    }
    seen.add(declaration.name);
  }
}
