import { SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readPrefixDeclarations from "./readPrefixDeclarations.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

const PROLOGUE =
  /^\s*(?:#[^\n]*\n\s*)*(?:PREFIX\s+([A-Za-z][\w.-]*)?:\s*<([^>]*)>|BASE\s*<[^>]*>)/i;
const SELECT = /^\s*(?:#[^\n]*\n\s*)*SELECT\s+(DISTINCT\s+|REDUCED\s+)?/i;
const THIS = /[?$]this\b/g;

/** Splits a query into its prefix declarations and the rest, which starts at SELECT. */
function splitPrologue(query: string): {
  prefixes: Array<[string, string]>;
  body: string;
} {
  const prefixes: Array<[string, string]> = [];
  let body = query;
  for (let match = PROLOGUE.exec(body); match; match = PROLOGUE.exec(body)) {
    const [whole, prefix = "", namespace] = match;
    if (namespace !== undefined) prefixes.push([prefix, namespace]);
    body = body.slice(whole.length);
  }
  return { prefixes, body };
}

/**
 * `sh:sparql`: a SELECT query whose solutions, for the focus node bound to
 * `$this`, are the validation results.
 *
 * The query runs as a subquery after the focus node is bound, with `$this`
 * renamed to the compiler's focus variable and added to the projection when
 * missing. `$currentShape` is replaced by the shape when the shape is an
 * IRI, and `$PATH` by the SPARQL path of a property shape. Prefix declarations come from `sh:prefixes`, or from the profile when
 * there is none, and are declared for the whole query.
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
      for (const forbidden of profile.forbiddenSparql) {
        if (forbidden.test(select.value)) {
          throw new Error(
            `SHACL: the SPARQL constraint ${formatTerm(constraint)} uses ${forbidden.source}`,
          );
        }
      }
      const prefixNodes = graph.findObjects(constraint, `${SH}prefixes`);
      const declared = readPrefixDeclarations(
        graph,
        prefixNodes.length > 0
          ? prefixNodes
          : profile.readDefaultPrefixes(graph),
      );
      const { prefixes, body } = splitPrologue(select.value);
      const selectMatch = SELECT.exec(body);
      if (!selectMatch) {
        throw new Error(
          `SHACL: the SPARQL constraint ${formatTerm(constraint)} is not a SELECT query`,
        );
      }
      const [head] = selectMatch;
      const projection = body.slice(head.length);
      const projected =
        /^\s*\*/.test(projection) || /^[^{]*[?$]this\b/.test(projection);
      const widened = projected ? body : `${head}$this ${projection}`;
      const shapeIri =
        shape.termType === "NamedNode" ? `<${shape.value}>` : undefined;

      return {
        component: `${SH}SPARQLConstraintComponent`,
        triples: [{ predicate: `${SH}sparql`, object: constraint }],
        references: [],
        source: constraint,
        messages: graph.findObjects(constraint, `${SH}message`),
        severity: graph.findObjects(constraint, `${SH}severity`).at(0)?.value,
        compile: (compile) => {
          for (const [prefix, namespace] of [...declared, ...prefixes]) {
            compile.declare(prefix, namespace);
          }
          let query = widened.replace(THIS, compile.focus);
          if (shapeIri) query = query.replace(/[?$]currentShape\b/g, shapeIri);
          if (compile.shape.path) {
            const path = compile.compilePath(compile.shape.path);
            query = query.replace(/\$PATH\b/g, () => path);
          }
          return { pattern: `{ ${query} }` };
        },
      };
    });
}
