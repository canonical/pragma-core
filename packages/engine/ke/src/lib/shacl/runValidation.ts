import type { ValidateOptions } from "../types.js";
import checkPatterns from "./checkPatterns.js";
import compileValidation from "./compileValidation.js";
import readShapes from "./readShapes.js";
import readShapesGraph from "./readShapesGraph.js";
import resolveProfile from "./resolveProfile.js";
import type { SelectRunner, ValidationRun } from "./types.js";

/**
 * Run the queries of a validation of a data graph against a shapes graph:
 * read the shapes under the profile, compile them to SPARQL and run each
 * query on the data, keeping its rows. Every read of the two graphs and of
 * `options` happens here, before the function returns; `validateGraph`
 * gathers the report from what is returned.
 *
 * @note Impure — runs queries against the stores behind `data` and `shapes`.
 * @throws When a shape is ill-formed or recursive, when a query fails, or
 * when the rows of a query report the failure of a SPARQL constraint; no
 * later query runs.
 */
export default function runValidation(
  data: SelectRunner,
  shapes: SelectRunner,
  options: ValidateOptions = {},
): ValidationRun {
  const profile = resolveProfile(options.profile);
  // The report is gathered later: a caller that changes the list meanwhile
  // changes nothing of this run.
  const conformanceDisallows = options.conformanceDisallows && [
    ...options.conformanceDisallows,
  ];
  const disallowed = profile.resolveDisallowed(conformanceDisallows);
  const graph = readShapesGraph(shapes);
  const model = readShapes(graph, profile);
  checkPatterns(shapes, graph, model);
  const queries = compileValidation(model, {
    disallowed,
    focus: options.focus,
  });
  const answers = queries.map((compiled) => {
    const rows = data(compiled.query);
    // A row of a failure query is a failure a nested constraint reports; a
    // row of a `sh:sparql` constraint reports one in `?failure`.
    const failed =
      compiled.kind === "failure"
        ? rows.length > 0
        : compiled.kind === "sparql" &&
          rows.some((row) => row.failure?.value === "true");
    if (failed) {
      throw new Error("SHACL: a SPARQL constraint reported a failure");
    }
    return { compiled, rows };
  });
  return { graph, model, profile, conformanceDisallows, disallowed, answers };
}
