import { SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import prepareSparqlSelect from "./prepareSparqlSelect.js";
import readPrefixDeclarations from "./readPrefixDeclarations.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

/**
 * `sh:sparql`: a SELECT query whose solutions, for the focus node bound to
 * `$this`, are the validation results.
 *
 * The query runs as a subquery after the focus node is bound, with `$this`
 * renamed to the focus variable. `$PATH` becomes the SPARQL path of a
 * property shape, and the profile says what the other shape variables stand for,
 * which keywords are refused and which severity the results take. Prefixes
 * come from `sh:prefixes`, or from the profile when there is none.
 */
export default function readSparql(scope: ReadScope): ConstraintDraft[] {
  const { graph, shape, profile } = scope;
  return graph
    .findObjects(shape, `${SH}sparql`)
    .filter((constraint) =>
      graph
        .findObjects(constraint, `${SH}deactivated`)
        .every((d) => d.value !== "true"),
    )
    .map((constraint) => {
      const [select] = graph.findObjects(constraint, `${SH}select`);
      if (!select) {
        throw new Error(
          `SHACL: the SPARQL constraint ${formatTerm(constraint)} has no sh:select`,
        );
      }
      const prefixNodes = graph.findObjects(constraint, `${SH}prefixes`);
      const prepared = prepareSparqlSelect(select.value, profile.sparql, {
        prefixes: readPrefixDeclarations(
          graph,
          prefixNodes.length > 0
            ? prefixNodes
            : profile.readDefaultPrefixes(graph),
        ),
        variables: profile.sparql.bindShapeVariables(shape),
        label: formatTerm(constraint),
      });
      return {
        component: `${SH}SPARQLConstraintComponent`,
        triples: [{ predicate: `${SH}sparql`, object: constraint }],
        references: [],
        source: constraint,
        reportsFailure: prepared.reportsFailure,
        messages: graph.findObjects(constraint, `${SH}message`),
        severity: profile.sparql.readSeverity(graph, constraint),
        compile: (compile) => ({
          pattern: `{ ${prepared.render(
            compile.focus,
            compile.shape.path && compile.compilePath(compile.shape.path),
          )} }`,
        }),
      };
    });
}
