import { describeValidationResult, type Store } from "@canonical/ke";

const SH_VIOLATION = "http://www.w3.org/ns/shacl#Violation";

/** Why a schema that promises required fields non-null cannot serve a store. */
export interface StoreRefusal {
  /**
   * - `"unvalidated"`: the store does not validate itself (`validation: "off"`).
   * - `"validating"`: a reload is under way and its run is not recorded yet.
   * - `"failed"`: the run could not complete (an unreadable shape).
   * - `"violations"`: the run has a result at sh:Violation.
   * - `"schema-changed"`: the store reloaded into shapes or definitions that
   *   compile to a different schema than the one serving the operation.
   * - `"reloaded"`: the store reloaded while the operation ran.
   */
  reason:
    | "unvalidated"
    | "validating"
    | "failed"
    | "violations"
    | "schema-changed"
    | "reloaded";
  /** One sentence for a person: the count and the first thing and property. */
  message: string;
  /** The number of results at sh:Violation (0 when the run has none). */
  violations: number;
}

/**
 * Why a store's data may not be served under a schema that promises its
 * required fields non-null, or undefined when it may: the store validates
 * itself and its latest run completed with no result at sh:Violation.
 * Warnings and infos never refuse. A server prints the message at boot and
 * keeps serving the report; a command line prints it and exits non-zero.
 */
export default function storeRefusal(store: Store): StoreRefusal | undefined {
  const run = store.validation;
  if (run === undefined) {
    return store.validationMode === "off"
      ? {
          reason: "unvalidated",
          message:
            'The store does not validate itself, so its required fields cannot be served non-null; create it with validation: "enforce".',
          violations: 0,
        }
      : {
          reason: "validating",
          message:
            "The store is reloading and has not validated its new data yet; send the operation again.",
          violations: 0,
        };
  }
  if (run.error !== undefined) {
    return {
      reason: "failed",
      message: `The store could not validate its data: ${run.error}`,
      violations: 0,
    };
  }
  const violations = run.results.filter(
    (result) => result.severity === SH_VIOLATION,
  );
  const [first] = violations;
  if (first === undefined) {
    return undefined;
  }
  const described = describeValidationResult(first, {
    prefixes: store.prefixes,
  });
  const sentence = /[.!?]$/.test(described.message)
    ? described.message
    : `${described.message}.`;
  const where = described.property
    ? `${described.thing}, ${described.property}`
    : described.thing;
  return {
    reason: "violations",
    message: `The store does not conform to its shapes: ${violations.length} ${violations.length === 1 ? "violation" : "violations"}, the first on ${where}: ${sentence} Query \`validation\` for the report.`,
    violations: violations.length,
  };
}
