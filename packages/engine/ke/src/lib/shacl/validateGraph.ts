import type {
  ShaclPath,
  Term,
  TermBinding,
  ValidateOptions,
  ValidationReport,
  ValidationResult,
} from "../types.js";
import checkPatterns from "./checkPatterns.js";
import compilePath from "./compilePath.js";
import compileValidation from "./compileValidation.js";
import { DEFAULT_DISALLOWED, SH, VARIABLE_PREFIX } from "./constants.js";
import readResultKey from "./readResultKey.js";
import readShapeIds from "./readShapeIds.js";
import readShapes from "./readShapes.js";
import readShapesGraph from "./readShapesGraph.js";
import resolveProfile from "./resolveProfile.js";
import type { CompiledQuery, ConstraintModel, SelectRunner } from "./types.js";

/**
 * Fill the `{?name}` and `{$name}` placeholders of a message: `this` is the
 * focus node, `value` the value and `path` the path; any other name is the
 * row's variable (SPARQL constraints) or the constraint's parameter of that
 * local name (core constraints, as `{$minCount}`). A placeholder with no
 * value is removed, so no message is served with one unfilled.
 */
function fillMessage(
  message: Term,
  lookup: (name: string) => string | undefined,
): Term {
  const value = message.value.replace(
    /\{[?$]([A-Za-z_]\w*)\}/g,
    (_whole, name: string) => lookup(name) ?? "",
  );
  return { ...message, value };
}

/** The lookup of a core result's message placeholders. */
function coreLookup(
  constraint: ConstraintModel,
  focus: Term,
  value: Term | undefined,
  path: ShaclPath | undefined,
): (name: string) => string | undefined {
  return (name) => {
    if (name === "this") return focus.value;
    if (name === "value") return value?.value;
    if (name === "path") return path ? compilePath(path) : undefined;
    return constraint.triples.find(
      ({ predicate }) => predicate === `${SH}${name}`,
    )?.object.value;
  };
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
  sourceShapeId: string,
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
          sourceShapeId,
          sourceConstraint: constraint.source,
          messages: row.message
            ? [row.message]
            : constraint.messages.map((message) =>
                fillMessage(message, (name) =>
                  name === "this" ? focus.value : row[name]?.value,
                ),
              ),
        },
      ];
    }
    const value = row[`${VARIABLE_PREFIX}value`];
    const path = readResultPath(row[`${VARIABLE_PREFIX}path`], shape.path);
    const lookup = coreLookup(constraint, focus, value, path);
    return [
      {
        focus,
        path,
        ...(value ? { value } : {}),
        component: constraint.component,
        severity: constraint.severity,
        sourceShape: shape.term,
        sourceShapeId,
        messages: constraint.messages.map((message) =>
          fillMessage(message, lookup),
        ),
      },
    ];
  });
}

/** Orders results by focus node, path, component, value and source shape. */
function compareResults(a: ValidationResult, b: ValidationResult): number {
  const [left, right] = [readResultKey(a), readResultKey(b)];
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
  const graph = readShapesGraph(shapes);
  const model = readShapes(graph, profile);
  checkPatterns(shapes, graph, model);
  const ids = readShapeIds(graph, model);
  const queries = compileValidation(model, {
    disallowed,
    focus: options.focus,
  });
  const results = queries
    .flatMap((compiled) =>
      readResults(
        compiled,
        data(compiled.query),
        ids.get(compiled.shape.key) as string,
      ),
    )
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
