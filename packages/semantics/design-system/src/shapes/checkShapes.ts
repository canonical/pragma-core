/**
 * Whether the design-system graph meets the requirements its own shapes state.
 *
 * The graph is `definitions/ontology.ttl` and every Turtle file under `data/`; the
 * shapes are `definitions/shapes.ttl`. Validation runs in `@canonical/ke`, under
 * SHACL 1.2. A result at `sh:Violation` is a requirement the data breaks; any other
 * severity is a requirement the data does not meet yet, reported and not enforced.
 *
 * A record held in a blank node (a block's property, a change log entry, a token
 * binding) has no IRI to name it by, so it is named by the block that holds it and
 * the property that holds it: `ds:global.component.button › hasProperty`.
 */
import { join } from "node:path";
import {
  createStore,
  type SelectResult,
  type SourceSpec,
  sparql,
  type Term,
} from "@canonical/ke";
import { NAMESPACES } from "../constants.js";

const VIOLATION = "http://www.w3.org/ns/shacl#Violation";

/** One validation result, worded for the person who fixes it at the source. */
export interface ShapeFinding {
  /** What the result is about: a prefixed IRI, or the holder of a blank-node record. */
  thing: string;
  /** The shape's `sh:message`. */
  message: string;
  /** The value the result names, when the constraint names one. */
  value?: string;
}

/** The findings of one validation, split by whether they are enforced. */
export interface ShapeCheck {
  /** Results at `sh:Violation`: requirements the data breaks. */
  violations: ShapeFinding[];
  /** Results at any other severity: requirements the data does not meet yet. */
  warnings: ShapeFinding[];
}

/** The package's graph: its ontology and its data. */
export function packageSources(root: string): SourceSpec[] {
  return [
    join(root, "definitions", "ontology.ttl"),
    join(root, "data", "**", "*.ttl"),
  ];
}

/** The package's shapes. */
export function packageShapes(root: string): SourceSpec[] {
  return [join(root, "definitions", "shapes.ttl")];
}

/** Write a design-system IRI in its prefixed form; leave any other term as it is. */
function compact(value: string): string {
  return value.startsWith(NAMESPACES.ds)
    ? `ds:${value.slice(NAMESPACES.ds.length)}`
    : value;
}

/** Read the local name of a property IRI: `…/hasProperty` gives `hasProperty`. */
function localName(iri: string): string {
  return iri.slice(Math.max(iri.lastIndexOf("/"), iri.lastIndexOf("#")) + 1);
}

/**
 * Validate a graph against shapes and word each result.
 *
 * @param sources - The graph, in the forms `createStore` takes.
 * @param shapes - The shapes, in the same forms.
 */
export async function checkShapes(
  sources: SourceSpec[],
  shapes: SourceSpec[],
): Promise<ShapeCheck> {
  const store = await createStore({ sources });
  try {
    const report = await store.validate({ shapes });
    const holders = new Map<string, string>();
    const held = (await store.query(
      sparql`SELECT ?holder ?property ?record WHERE { ?holder ?property ?record FILTER(isBlank(?record)) }`,
    )) as SelectResult;
    for (const row of held.termBindings) {
      holders.set(
        row.record.value,
        `${compact(row.holder.value)} › ${localName(row.property.value)}`,
      );
    }
    const name = (term: Term): string =>
      term.termType === "BlankNode"
        ? (holders.get(term.value) ?? `_:${term.value}`)
        : compact(term.value);

    const check: ShapeCheck = { violations: [], warnings: [] };
    for (const result of report.results) {
      const finding: ShapeFinding = {
        thing: name(result.focus),
        message: result.messages[0]?.value ?? result.component,
        ...(result.value ? { value: name(result.value) } : {}),
      };
      (result.severity === VIOLATION ? check.violations : check.warnings).push(
        finding,
      );
    }
    return check;
  } finally {
    store.dispose();
  }
}

/**
 * Print findings grouped by message, most frequent first, each with the things it
 * is about.
 *
 * @param findings - The findings to print.
 * @param limit - How many things to list under one message; the rest are counted.
 */
export function formatFindings(
  findings: ShapeFinding[],
  limit = Number.POSITIVE_INFINITY,
): string {
  const byMessage = new Map<string, string[]>();
  for (const { thing, message, value } of findings) {
    const things = byMessage.get(message) ?? [];
    things.push(value === undefined ? thing : `${thing} → ${value}`);
    byMessage.set(message, things);
  }
  return [...byMessage]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([message, things]) => {
      const listed = things.slice(0, limit).map((thing) => `  ${thing}`);
      if (things.length > limit) {
        listed.push(`  … and ${things.length - limit} more`);
      }
      return [`${things.length} × ${message}`, ...listed].join("\n");
    })
    .join("\n");
}
