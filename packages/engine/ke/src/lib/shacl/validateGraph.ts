import type {
  ShaclPath,
  Term,
  TermBinding,
  ValidateOptions,
  ValidationReport,
  ValidationResult,
} from "../types.js";
import compileValidation, { type CompiledQuery } from "./compileValidation.js";
import { DEFAULT_DISALLOWED, VARIABLE_PREFIX } from "./constants.js";
import readShapes from "./readShapes.js";
import readShapesGraph from "./readShapesGraph.js";
import resolveProfile from "./resolveProfile.js";
import type { ConstraintModel, SelectRunner } from "./types.js";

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
  return rows.flatMap((row): ValidationResult[] => {
    // Every row binds the focus, and the index of a constraint of the query.
    const focus = row[compiled.focus] as Term;
    const index = compiled.sparql
      ? 0
      : Number(row[`${VARIABLE_PREFIX}c`]?.value);
    const constraint = compiled.constraints.at(index) as ConstraintModel;
    if (compiled.sparql) {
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

/**
 * Validate a data graph against a shapes graph: read the shapes under the
 * profile, compile them to SPARQL, run the queries on the data and gather
 * the results into a report.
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
  const results = queries.flatMap((compiled) =>
    readResults(compiled, data(compiled.query)),
  );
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
