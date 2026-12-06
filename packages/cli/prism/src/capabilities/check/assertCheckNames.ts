import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import { PragmaError } from "../../kernel/error/index.js";
import { CHECK_NAME, RESERVED_CHECK_NAMES } from "./constants.js";

/**
 * Refuse a distribution whose declared checks cannot all be commands and
 * tools: each name must be lowercase words joined by hyphens, not `check`,
 * and not another declared check's.
 *
 * @param declarations - The checks, in declared order.
 * @param configFile - The file the distribution is authored in, for the message.
 * @throws PragmaError CONFIG_ERROR naming the field and the name.
 */
export default function assertCheckNames(
  declarations: readonly CheckDeclaration[],
  configFile: string,
): void {
  const seen = new Set<string>();
  for (const [index, { name }] of declarations.entries()) {
    const field = `Distribution.checks[${index}].name`;
    const problem = !CHECK_NAME.test(name)
      ? "is not lowercase words joined by hyphens"
      : RESERVED_CHECK_NAMES.includes(name)
        ? "is the name of the check command itself"
        : seen.has(name)
          ? "is declared twice"
          : undefined;
    if (problem !== undefined) {
      throw PragmaError.configError(
        `Invalid ${field} in ${configFile}: ${JSON.stringify(name)} ${problem}.`,
        { recovery: { message: `In ${configFile}, rename the check.` } },
      );
    }
    seen.add(name);
  }
}
