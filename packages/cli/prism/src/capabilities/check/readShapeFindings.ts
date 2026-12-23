/**
 * The one place `check` reads the store's SHACL validation report, and the
 * one place it decides whether that report lets the project pass.
 *
 * The report is the store's own recorded run when the store validates itself
 * (`store.validation`), else a fresh `store.validate()` with the shapes read
 * from the store; each result is put into words by the engine
 * (`describeValidationResult`). A finding names the thing and the property,
 * never a file: the store keeps no record of which file a statement came
 * from. The verdict is "violation-free" (no result at `sh:Violation`), never
 * `conforms`, which under SHACL 1.2 is false with any warning.
 */

import {
  describeValidationResult,
  type Store,
  type ValidationReport,
} from "@canonical/ke";

const SH = "http://www.w3.org/ns/shacl#";

/** How a result is counted: a violation fails the project, the rest do not. */
export type ShapeSeverity = "violation" | "warning" | "info";

/** One validation result, as `check` reports it. */
export interface ShapeFinding {
  readonly severity: ShapeSeverity;
  /** The focus node, as a prefixed name where one fits. */
  readonly thing: string;
  /** The result's path, when it has one. */
  readonly property?: string;
  readonly message: string;
}

/** What reading the report found. */
export interface ShapeReading {
  readonly findings: readonly ShapeFinding[];
  /**
   * Whether the store is fit to pass: no violation, and a run that
   * completed. Every rule about which stores pass is decided here.
   */
  readonly fit: boolean;
}

/** The severity a result counts as: an unknown severity counts as a violation. */
function severityOf(iri: string): ShapeSeverity {
  if (iri === `${SH}Warning`) return "warning";
  if (iri === `${SH}Info`) return "info";
  return "violation";
}

/**
 * Read the report and decide whether it passes.
 *
 * @param store - The project's store.
 * @param prefixes - The prefixes to name things with.
 * @returns `undefined` when the graph declares no shapes, else the findings
 *   and the verdict.
 * @throws Error when the run could not complete (a shape the engine cannot
 *   read), with the engine's reason.
 * @note Impure — queries and validates the store.
 */
export async function readShapeFindings(
  store: Store,
  prefixes: Readonly<Record<string, string>>,
): Promise<ShapeReading | undefined> {
  const declared = await store.query(
    `SELECT ?shape WHERE { { ?shape a <${SH}NodeShape> } UNION { ?shape a <${SH}PropertyShape> } UNION { ?shape <${SH}targetClass> ?class } } LIMIT 1` as never,
  );
  if (declared.type !== "select" || declared.bindings.length === 0) {
    return undefined;
  }
  const report: ValidationReport = store.validation ?? (await store.validate());
  if (report.error !== undefined) throw new Error(report.error);
  const findings = report.results.map((result) => ({
    severity: severityOf(result.severity),
    ...describeValidationResult(result, { prefixes, lang: "en" }),
  }));
  return {
    findings,
    fit: findings.every((finding) => finding.severity !== "violation"),
  };
}
