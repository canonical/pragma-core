import type { Term } from "../types.js";
import { SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import { nameShape } from "./readShapes.js";
import type { GraphIndex, SelectRunner, ShapesModel } from "./types.js";

const PATTERN_COMPONENT = `${SH}PatternConstraintComponent`;

/**
 * Refuse a shape whose `sh:pattern`, with its `sh:flags`, is not a regular
 * expression the store can run. The store's `REGEX` decides, in its own
 * dialect: it answers nothing for an expression it cannot compile, which
 * would otherwise read as a value that does not match, for every value.
 *
 * @throws When a pattern or its flags do not compile, naming the shape.
 * @note Impure — asks the store to compile each pattern.
 */
export default function checkPatterns(
  select: SelectRunner,
  graph: GraphIndex,
  model: ShapesModel,
): void {
  for (const shape of model.values()) {
    for (const constraint of shape.constraints) {
      if (constraint.component !== PATTERN_COMPONENT) continue;
      const of = (name: string) =>
        constraint.triples.find(({ predicate }) => predicate === `${SH}${name}`)
          ?.object;
      // A pattern constraint is declared by its sh:pattern triple.
      const pattern = of("pattern") as Term;
      const flags = of("flags");
      const literal = (value: string) =>
        formatTerm({ termType: "Literal", value });
      // SPARQL's REGEX takes the XPath flags s, m, i and x; any other
      // letter is not a flag the shape can mean.
      const known = flags === undefined || /^[smix]*$/.test(flags.value);
      const [row] = known
        ? select(
            `SELECT ?ok WHERE { BIND(REGEX("", ${literal(pattern.value)}${flags ? `, ${literal(flags.value)}` : ""}) AS ?ok) }`,
          )
        : [];
      if (row?.ok === undefined) {
        throw new Error(
          `SHACL: ${nameShape(graph, shape.term)} has an sh:pattern ${literal(pattern.value)}${flags ? ` with sh:flags ${literal(flags.value)}` : ""} that is not a regular expression the store can run`,
        );
      }
    }
  }
}
