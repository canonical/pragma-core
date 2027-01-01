import type { RdfFormat } from "../lib/types.js";

/**
 * The file extensions `readSources` knows, in lower case with their dot, and
 * the format each one stands for. A file with any other extension is refused.
 */
export const FORMAT_BY_EXTENSION: ReadonlyMap<string, RdfFormat> = new Map<
  string,
  RdfFormat
>([
  [".ttl", "turtle"],
  [".nt", "ntriples"],
  [".ntriples", "ntriples"],
  [".nq", "nquads"],
  [".nquads", "nquads"],
  [".rdf", "rdfxml"],
  [".xml", "rdfxml"],
  [".rdfxml", "rdfxml"],
]);
