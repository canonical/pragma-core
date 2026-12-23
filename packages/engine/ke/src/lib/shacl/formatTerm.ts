import type { Term } from "../types.js";

/** Escapes a string for a quoted SPARQL or N-Triples literal. */
function escapeLexical(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what must be escaped
  return value.replace(/[\\"\u0000-\u001f]/g, (char) => {
    switch (char) {
      case "\\":
        return "\\\\";
      case '"':
        return '\\"';
      case "\n":
        return "\\n";
      case "\r":
        return "\\r";
      case "\t":
        return "\\t";
      default:
        return `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
    }
  });
}

/**
 * Format a term in N-Triples syntax, which SPARQL also accepts for IRIs and
 * literals. Blank nodes keep their store label (`_:label`), so the result
 * also serves as a stable key for a term.
 *
 * @example
 * ```ts
 * formatTerm({ termType: "Literal", value: "4", datatype: XSD_INTEGER });
 * // → "\"4\"^^<http://www.w3.org/2001/XMLSchema#integer>"
 * ```
 */
export default function formatTerm(term: Term): string {
  if (term.termType === "NamedNode") return `<${term.value}>`;
  if (term.termType === "BlankNode") return `_:${term.value}`;
  const quoted = `"${escapeLexical(term.value)}"`;
  if (term.language) {
    return term.direction
      ? `${quoted}@${term.language}--${term.direction}`
      : `${quoted}@${term.language}`;
  }
  return term.datatype ? `${quoted}^^<${term.datatype}>` : quoted;
}
