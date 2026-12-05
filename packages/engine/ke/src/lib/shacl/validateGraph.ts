import type {
  ShaclPath,
  Term,
  TermBinding,
  ValidateOptions,
  ValidationReport,
  ValidationResult,
} from "../types.js";
import compilePath from "./compilePath.js";
import compileValidation from "./compileValidation.js";
import { DEFAULT_DISALLOWED, VARIABLE_PREFIX } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readShapes from "./readShapes.js";
import readShapesGraph from "./readShapesGraph.js";
import resolveProfile from "./resolveProfile.js";
import type { CompiledQuery, ConstraintModel, SelectRunner } from "./types.js";

/** Replaces `{?name}` and `{$name}` in a message with the row's values; `this` is the focus node. */
function fillMessage(message: Term, row: TermBinding, focus: Term): Term {
  const value = message.value.replace(
    /\{[?$]([A-Za-z_]\w*)\}/g,
    (whole, name: string) =>
      (name === "this" ? focus : row[name])?.value ?? whole,
  );
  return { ...message, value };
}

/** The path a result reports: an IRI the row names, or the shape's path. */
function readResultPath(
  iri: Term | undefined,
  shapePath: ShaclPath | undefined,
) {
  return iri?.termType === "NamedNode"
    ? ({ kind: "predicate", iri: iri.value } as ShaclPath)
    : shapePath;
}

/** Turns the rows of one compiled query into validation results. */
function readResults(
  compiled: CompiledQuery,
  rows: TermBinding[],
): ValidationResult[] {
  const { shape } = compiled;
  if (compiled.kind === "failure" && rows.length > 0) {
    throw new Error("SHACL: a SPARQL constraint reported a failure");
  }
  return rows.flatMap((row): ValidationResult[] => {
    // Every row binds the focus, and the index of a constraint of the query.
    const focus = row[compiled.focus] as Term;
    const sparql = compiled.kind === "sparql";
    const index = sparql ? 0 : Number(row[`${VARIABLE_PREFIX}c`]?.value);
    const constraint = compiled.constraints.at(index) as ConstraintModel;
    if (sparql) {
      if (row.failure?.value === "true") {
        throw new Error("SHACL: a SPARQL constraint reported a failure");
      }
      return [
        {
          focus,
          path: readResultPath(row.path, shape.path),
          value: row.value ?? focus,
          component: constraint.component,
          severity: constraint.severity,
          sourceShape: shape.term,
          sourceConstraint: constraint.source,
          messages: row.message
            ? [row.message]
            : constraint.messages.map((message) =>
                fillMessage(message, row, focus),
              ),
        },
      ];
    }
    const value = row[`${VARIABLE_PREFIX}value`];
    return [
      {
        focus,
        path: readResultPath(row[`${VARIABLE_PREFIX}path`], shape.path),
        ...(value ? { value } : {}),
        component: constraint.component,
        severity: constraint.severity,
        sourceShape: shape.term,
        messages: constraint.messages,
      },
    ];
  });
}

/** The fields a result is ordered by, most significant first. */
function readSortKey(result: ValidationResult): string[] {
  const term = (value: Term | undefined) => (value ? formatTerm(value) : "");
  return [
    term(result.focus),
    result.path ? compilePath(result.path) : "",
    result.component,
    term(result.value),
    term(result.sourceShape),
    term(result.sourceConstraint),
    result.severity,
    result.messages.map(formatTerm).join(" "),
  ];
}

/** Orders results by focus node, path, component, value and source shape. */
function compareResults(a: ValidationResult, b: ValidationResult): number {
  const [left, right] = [readSortKey(a), readSortKey(b)];
  const index = left.findIndex(
    (field, position) => field !== right.at(position),
  );
  if (index < 0) return 0;
  return (left.at(index) as string) < (right.at(index) as string) ? -1 : 1;
}

/**
 * Validate a data graph against a shapes graph: read the shapes under the
 * profile, compile them to SPARQL, run the queries on the data and gather
 * the results into a report, ordered by focus node, path, component, value
 * and source shape.
 *
 * @note Impure — runs queries against the stores behind `data` and `shapes`.
 * @throws When a shape is ill-formed or recursive, or a query fails.
 */
export default function validateGraph(
  data: SelectRunner,
  shapes: SelectRunner,
  options: ValidateOptions = {},
): ValidationReport {
  const profile = resolveProfile(options.profile);
  const disallowed = profile.resolveDisallowed(options.conformanceDisallows);
  const model = readShapes(readShapesGraph(shapes), profile);
  const queries = compileValidation(model, {
    disallowed,
    focus: options.focus,
  });
  const results = queries
    .flatMap((compiled) => readResults(compiled, data(compiled.query)))
    .sort(compareResults);
  const requested = options.conformanceDisallows;
  const custom =
    requested !== undefined &&
    (requested.length !== DEFAULT_DISALLOWED.length ||
      requested.some((severity) => !DEFAULT_DISALLOWED.includes(severity)));
  return {
    conforms: !results.some((result) => disallowed(result.severity)),
    results,
    profile: profile.name,
    ...(custom ? { conformanceDisallows: [...requested] } : {}),
  };
}
