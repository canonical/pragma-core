import {
  describeValidationResult,
  type Store,
  type ValidationReport,
} from "@canonical/ke";

const SH_VIOLATION = "http://www.w3.org/ns/shacl#Violation";

/** Why a store that enforces its shapes is not served. */
export interface StoreRefusal {
  /**
   * - `"failed"`: the run could not complete (an unreadable shape).
   * - `"violations"`: the run has a result at sh:Violation.
   */
  reason: "failed" | "violations";
  /**
   * One sentence for the operator: the count and the first thing and
   * property. It names data: a server logs it, and GraphQL answers only
   * with `details` where the report may be shown.
   */
  message: string;
  /** The number of results at sh:Violation (0 when the run has none). */
  violations: number;
  /** What the message names, as data. */
  details?: Record<string, unknown>;
}

/** The refusal a run's own results decide, once per run. */
const byRun = new WeakMap<
  ValidationReport,
  { refusal: StoreRefusal | undefined }
>();

const refusalOfRun = (
  run: ValidationReport,
  store: Store,
): StoreRefusal | undefined => {
  if (run.error !== undefined) {
    return {
      reason: "failed",
      message: `The store could not validate its data: ${run.error}`,
      violations: 0,
      details: { error: run.error },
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
    details: {
      first: {
        focus: first.focus.termType === "NamedNode" ? first.focus.value : null,
        path: described.property ?? null,
        message: described.message,
      },
    },
  };
};

/**
 * Why a store that enforces its shapes (`validation: "enforce"`) may not
 * be served, or undefined when it may: its recorded run completed with
 * no result at sh:Violation. Warnings and infos never refuse, and a store
 * in another mode promises nothing, so it is never refused. A server logs
 * the message at boot and keeps serving the report; a command line prints
 * it and exits non-zero.
 */
export default function storeRefusal(store: Store): StoreRefusal | undefined {
  if (store.validationMode !== "enforce") {
    return undefined;
  }
  // A store that enforces its shapes holds its run: the type says so.
  const run = store.validation;
  let own = byRun.get(run);
  if (!own) {
    own = { refusal: refusalOfRun(run, store) };
    byRun.set(run, own);
  }
  return own.refusal;
}
