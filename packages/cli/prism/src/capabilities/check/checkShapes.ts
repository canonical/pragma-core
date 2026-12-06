/**
 * The fourth check: where the packages declare SHACL shapes, the validation
 * report, counted by severity. A violation fails the project; a warning or an
 * info is reported and does not.
 */

import type { StoreSession } from "../../kernel/runtime/index.js";
import { readShapeFindings } from "./readShapeFindings.js";
import type { CheckStep } from "./types.js";

/**
 * Validate the built store against its shapes.
 *
 * @param session - The session the contract check booted.
 * @returns The check's outcome.
 * @note Impure — validates the store.
 */
export async function checkShapes(session: StoreSession): Promise<CheckStep> {
  let results: Awaited<ReturnType<typeof readShapeFindings>>;
  try {
    results = await readShapeFindings(session.store, session.prefixes);
  } catch (error) {
    return {
      id: "shapes",
      status: "fail",
      summary: "the shapes cannot be read",
      findings: [
        {
          severity: "failure",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
  if (results === undefined) {
    return {
      id: "shapes",
      status: "pass",
      summary: "no shapes are declared",
      findings: [],
    };
  }
  const count = (severity: string): number =>
    results.filter((result) => result.severity === severity).length;
  const violations = count("violation");
  return {
    id: "shapes",
    status: violations > 0 ? "fail" : "pass",
    summary: `${violations} violation(s), ${count("warning")} warning(s), ${count("info")} info`,
    findings: results.map((result) => ({
      severity: result.severity === "violation" ? "failure" : "warning",
      thing: result.thing,
      ...(result.property === undefined ? {} : { property: result.property }),
      message: result.message,
    })),
  };
}
