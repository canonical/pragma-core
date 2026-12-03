import compilePath from "../../src/lib/shacl/compilePath.js";
import { SH } from "../../src/lib/shacl/constants.js";
import formatTerm from "../../src/lib/shacl/formatTerm.js";
import readPath from "../../src/lib/shacl/readPath.js";
import type { GraphIndex } from "../../src/lib/shacl/types.js";
import type { Term } from "../../src/lib/types.js";
import formatResultLine from "./formatResultLine.js";

/**
 * The canonical lines of an expected validation report, read as RDF from
 * the manifest: one line for `sh:conforms`, one per
 * `sh:conformanceDisallows` value and one per result, sorted. The report
 * `store.validate()` returns gives its lines through `formatActualReport`;
 * the two are isomorphic graphs, under the suite's comparison rules,
 * exactly when their lines are equal.
 *
 * A result line holds the values of the predicates the suite compares, as
 * N-Triples terms. Blank nodes of the data and shapes keep the label of the
 * one parse both reports come from, so they match only themselves. A
 * result path is written as its SPARQL path, which spells the path's blank
 * node structure out as a tree; the suite asks for shared path nodes to be
 * copied before comparing, so a tree is what it compares.
 */
export default function formatExpectedReport(
  graph: GraphIndex,
  report: Term,
): string[] {
  const [conforms] = graph.findObjects(report, `${SH}conforms`);
  const lines = [
    `conforms=${conforms?.value}`,
    ...graph
      .findObjects(report, `${SH}conformanceDisallows`)
      .map((severity) => `disallows=${formatTerm(severity)}`),
  ];
  for (const result of graph.findObjects(report, `${SH}result`)) {
    lines.push(
      formatResultLine((field) =>
        graph
          .findObjects(result, field)
          .map((value) =>
            field === `${SH}resultPath`
              ? compilePath(readPath(graph, value))
              : formatTerm(value),
          ),
      ),
    );
  }
  return lines.sort();
}
