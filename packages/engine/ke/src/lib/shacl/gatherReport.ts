import type {
  ShaclPath,
  Term,
  TermBinding,
  ValidationReport,
  ValidationResult,
} from "../types.js";
import compilePath from "./compilePath.js";
import { DEFAULT_DISALLOWED, SH, VARIABLE_PREFIX } from "./constants.js";
import readResultKey from "./readResultKey.js";
import readShapeIds from "./readShapeIds.js";
import type { CompiledQuery, ConstraintModel, ValidationRun } from "./types.js";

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
  return rows.flatMap((row): ValidationResult[] => {
    // Every row binds the focus, and the index of a constraint of the query.
    const focus = row[compiled.focus] as Term;
    const sparql = compiled.kind === "sparql";
    const index = sparql ? 0 : Number(row[`${VARIABLE_PREFIX}c`]?.value);
    const constraint = compiled.constraints.at(index) as ConstraintModel;
    if (sparql) {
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
 * Gather the report of a validation whose queries have run: give every
 * shape its stable identity, read the rows of each query as results, and
 * order the results by focus node, path, component, value and source
 * shape. It runs no query.
 *
 * @throws When there is a blank-node shape and the platform has no
 * `crypto.subtle` to compute its identity with.
 */
export default async function gatherReport(
  run: ValidationRun,
): Promise<ValidationReport> {
  const { graph, model, profile, disallowed, answers } = run;
  const ids = await readShapeIds(graph, model);
  const results = answers
    .flatMap(({ compiled, rows }) =>
      readResults(compiled, rows, ids.get(compiled.shape.key) as string),
    )
    .sort(compareResults);
  const requested = run.conformanceDisallows;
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
