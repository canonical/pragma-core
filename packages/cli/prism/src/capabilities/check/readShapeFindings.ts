/**
 * The one place `check` reads the store's SHACL validation report.
 *
 * Everything else in `check` sees the report through {@link ShapeFinding}:
 * a severity, the thing a result is about, the property, and a sentence. A
 * finding names no file and no line, because the store keeps no record of
 * which file a statement came from.
 *
 * Today the report comes from `store.validate()`, with the shapes read from
 * the store itself, and the thing, property and sentence are worked out here.
 * Once the engine keeps its own report and describes each result, this
 * module reads that instead (the store's recorded run, and the engine's own
 * description of a result) and nothing outside it changes. Severity is
 * counted rather than read from `conforms`: under SHACL 1.2 any warning makes
 * `conforms` false, while `check` fails on violations only.
 */

import type { Store, Term, ValidationResult } from "@canonical/ke";
import { compactUri } from "../../kernel/render/index.js";

const SH = "http://www.w3.org/ns/shacl#";

/** How a result is counted: a violation fails the project, the rest do not. */
export type ShapeSeverity = "violation" | "warning" | "info";

/** One validation result, as `check` reports it. */
export interface ShapeFinding {
  readonly severity: ShapeSeverity;
  /** The focus node, as a prefixed name where one fits. */
  readonly thing: string;
  /** The property of the result's path, when it is a single property. */
  readonly property?: string;
  readonly message: string;
}

/** The severity a result counts as: an unknown severity counts as a violation. */
function severityOf(iri: string): ShapeSeverity {
  if (iri === `${SH}Warning`) return "warning";
  if (iri === `${SH}Info`) return "info";
  return "violation";
}

/** A term as text: a prefixed name for an IRI, the value otherwise. */
function show(term: Term, prefixes: Readonly<Record<string, string>>): string {
  return term.termType === "NamedNode"
    ? compactUri(term.value, prefixes)
    : term.value;
}

/** The sentence for one result: the shape's own message, else its constraint. */
function messageOf(
  result: ValidationResult,
  prefixes: Readonly<Record<string, string>>,
): string {
  const own = result.messages.find((message) => message.value.trim() !== "");
  if (own) return own.value;
  const component = compactUri(result.component, prefixes);
  return result.value
    ? `fails ${component} on ${show(result.value, prefixes)}`
    : `fails ${component}`;
}

/**
 * Validate the store against the shapes it holds.
 *
 * @param store - The project's store.
 * @param prefixes - The prefixes to name things with.
 * @returns `undefined` when the graph declares no shapes, else one finding
 *   per result, in the report's order.
 * @throws The engine's error when a shape cannot be read.
 * @note Impure — queries and validates the store.
 */
export async function readShapeFindings(
  store: Store,
  prefixes: Readonly<Record<string, string>>,
): Promise<readonly ShapeFinding[] | undefined> {
  const declared = await store.query(
    `SELECT ?shape WHERE { { ?shape a <${SH}NodeShape> } UNION { ?shape a <${SH}PropertyShape> } UNION { ?shape <${SH}targetClass> ?class } } LIMIT 1` as never,
  );
  if (declared.type !== "select" || declared.bindings.length === 0) {
    return undefined;
  }
  const report = await store.validate();
  return report.results.map((result) => ({
    severity: severityOf(result.severity),
    thing: show(result.focus, prefixes),
    ...(result.path?.kind === "predicate"
      ? { property: compactUri(result.path.iri, prefixes) }
      : {}),
    message: messageOf(result, prefixes),
  }));
}
