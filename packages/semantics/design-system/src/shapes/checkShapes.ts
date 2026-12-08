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
 *
 * A check that validated nothing would pass, so it refuses to: it throws unless the
 * shapes hold at least the expected number of targeting node shapes and the graph
 * at least the expected number of nodes those shapes target.
 */
import { join } from "node:path";
import {
  createStore,
  type SelectResult,
  type ShaclPath,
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
  /** The local name of the property the result is about, when it has one. */
  property?: string;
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
  /** How many node shapes declare a target. */
  nodeShapes: number;
  /** How many nodes of the graph the shapes that target a class reach. */
  focusNodes: number;
}

/** The least a check must have covered to count as having validated anything. */
export interface ShapeCoverage {
  /** The fewest node shapes with a target the shapes may hold. */
  nodeShapes: number;
  /** The fewest nodes the graph may hold that a class-targeting shape reaches. */
  focusNodes: number;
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

/** Name a result's path by its property: `name`, or `^hasTokenBinding` inverted. */
function pathName(path: ShaclPath | undefined): string | undefined {
  if (path?.kind === "predicate") {
    return localName(path.iri);
  }
  if (path?.kind === "inverse" && path.path.kind === "predicate") {
    return `^${localName(path.path.iri)}`;
  }
  return undefined;
}

/** The node shapes that target a class or the subjects of a property, and what. */
async function readTargets(
  shapes: SourceSpec[],
): Promise<SelectResult["termBindings"]> {
  const store = await createStore({ sources: shapes });
  try {
    const rows = (await store.query(
      sparql`SELECT ?shape ?class ?property WHERE {
        { ?shape <http://www.w3.org/ns/shacl#targetClass> ?class }
        UNION
        { ?shape <http://www.w3.org/ns/shacl#targetSubjectsOf> ?property }
      }`,
    )) as SelectResult;
    return rows.termBindings;
  } finally {
    store.dispose();
  }
}

/**
 * Validate a graph against shapes and word each result.
 *
 * @param sources - The graph, in the forms `createStore` takes.
 * @param shapes - The shapes, in the same forms.
 * @param minimum - The least the shapes and the graph must hold; one of each by
 * default.
 * @throws When the shapes or the graph hold less than the minimum: a missing
 * shapes file or an empty `data/` would otherwise pass with nothing validated.
 */
export async function checkShapes(
  sources: SourceSpec[],
  shapes: SourceSpec[],
  minimum: ShapeCoverage = { nodeShapes: 1, focusNodes: 1 },
): Promise<ShapeCheck> {
  const targets = await readTargets(shapes);
  const nodeShapes = new Set(targets.map((row) => row.shape.value)).size;
  if (nodeShapes < minimum.nodeShapes) {
    throw new Error(
      `The shapes hold ${nodeShapes} node shape(s) with a target, fewer than the ${minimum.nodeShapes} expected: is the shapes file missing or empty?`,
    );
  }
  const store = await createStore({ sources });
  try {
    // Only class targets count: a shape on the subjects of rdf:type also
    // reaches the ontology's own terms, which are there with no data at all.
    const classes = new Set(
      targets.flatMap((row) => (row.class ? [row.class.value] : [])),
    );
    const typed = (await store.query(
      sparql`SELECT DISTINCT ?focus ?class WHERE {
        ?focus a/<http://www.w3.org/2000/01/rdf-schema#subClassOf>* ?class
      }`,
    )) as SelectResult;
    const focusNodes = new Set(
      typed.termBindings
        .filter((row) => classes.has(row.class.value))
        .map((row) => row.focus.value),
    ).size;
    if (focusNodes < minimum.focusNodes) {
      throw new Error(
        `The graph holds ${focusNodes} node(s) the shapes target, fewer than the ${minimum.focusNodes} expected: is data/ missing or empty?`,
      );
    }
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

    const check: ShapeCheck = {
      violations: [],
      warnings: [],
      nodeShapes,
      focusNodes,
    };
    for (const result of report.results) {
      const property = pathName(result.path);
      const finding: ShapeFinding = {
        thing: name(result.focus),
        ...(property === undefined ? {} : { property }),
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
 * is about and, after a colon, the property.
 *
 * @param findings - The findings to print.
 * @param limit - How many things to list under one message; the rest are counted.
 */
export function formatFindings(
  findings: ShapeFinding[],
  limit = Number.POSITIVE_INFINITY,
): string {
  const byMessage = new Map<string, string[]>();
  for (const { thing, property, message, value } of findings) {
    const things = byMessage.get(message) ?? [];
    const about = property === undefined ? thing : `${thing}: ${property}`;
    things.push(value === undefined ? about : `${about} → ${value}`);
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
