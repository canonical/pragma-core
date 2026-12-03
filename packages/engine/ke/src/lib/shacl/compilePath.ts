import type { ShaclPath } from "../types.js";

const OPERATORS = { zeroOrMore: "*", oneOrMore: "+", zeroOrOne: "?" } as const;

/**
 * Compile a SHACL path to a SPARQL property path expression.
 *
 * @example
 * ```ts
 * compilePath({ kind: "inverse", path: { kind: "predicate", iri: "http://ex/p" } });
 * // → "^(<http://ex/p>)"
 * ```
 */
export default function compilePath(path: ShaclPath): string {
  switch (path.kind) {
    case "predicate":
      return `<${path.iri}>`;
    case "inverse":
      return `^(${compilePath(path.path)})`;
    case "sequence":
      return `(${path.paths.map(compilePath).join("/")})`;
    case "alternative":
      return `(${path.paths.map(compilePath).join("|")})`;
    default:
      return `(${compilePath(path.path)})${OPERATORS[path.kind]}`;
  }
}
