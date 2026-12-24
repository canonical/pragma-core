import { globSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { RdfFormat, Source } from "../lib/types.js";
import { FORMAT_BY_EXTENSION } from "./constants.js";

/**
 * Resolve one pattern to absolute file paths: the matches of a glob, sorted,
 * or the one path a literal pattern names.
 *
 * @note Impure — reads directories to match a glob.
 */
function resolvePattern(pattern: string, cwd: string): string[] {
  if (!/[*?[]/.test(pattern)) return [resolve(cwd, pattern)];
  return globSync(pattern, { cwd })
    .map((match) => resolve(cwd, match))
    .sort();
}

/**
 * Read the format a file's extension stands for.
 *
 * @throws When the extension is not in the table.
 */
function readFormat(file: string): RdfFormat {
  const format = FORMAT_BY_EXTENSION.get(extname(file).toLowerCase());
  if (format === undefined) {
    throw new Error(
      `ke: the extension of ${file} names no RDF format: use one of ${[...FORMAT_BY_EXTENSION.keys()].join(", ")}, or give readSources() a format`,
    );
  }
  return format;
}

/**
 * Read a file as text.
 *
 * @note Impure — reads the file.
 * @throws When the file cannot be read, with its path: the error of the
 *   platform does not always name it.
 */
function readText(file: string): string {
  try {
    return readFileSync(file, "utf-8");
  } catch (error) {
    throw new Error(`ke: cannot read ${file}: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/**
 * Read RDF files into sources, the form `createStore()` and
 * `store.validate({ shapes })` take.
 *
 * - A pattern that holds `*`, `?` or `[` is a glob, matched as Node's
 *   `globSync` does. Its matches are sorted by path, so the order does not
 *   depend on the file system. A glob that matches nothing gives no source.
 * - Any other pattern is the path of one file, which must exist.
 * - Patterns are read in the order given. A file that two patterns name gives
 *   two sources.
 * - The format of a file comes from its extension, in any letter case: `.ttl`
 *   is Turtle; `.nt` and `.ntriples` are N-Triples; `.nq` and `.nquads` are
 *   N-Quads; `.rdf`, `.xml` and `.rdfxml` are RDF/XML. Any other extension is
 *   refused, that of a directory a glob matches included.
 *
 * @param options.patterns - Paths and globs, relative to `cwd` or absolute.
 * @param options.cwd - The directory relative patterns start from. A relative
 *   `cwd` starts from the directory the process works in.
 * @param options.format - The format of every file. Extensions are then not
 *   read.
 * @param options.graph - The named graph every source loads into. Without it
 *   they load into the default graph.
 * @returns One source per file: its text, its format, the graph, and its
 *   absolute path as `label`.
 * @note Impure — reads directories and files.
 * @throws When a file does not exist or cannot be read, or when its extension
 *   is not one of the above and no `format` is given. The error names the
 *   file.
 *
 * @example
 * ```ts
 * import { readSources } from "@canonical/ke/node";
 *
 * const sources = readSources({
 *   patterns: ["ontology.ttl", "data/*.ttl"],
 *   cwd: import.meta.dirname,
 * });
 * ```
 */
export default function readSources(options: {
  patterns: string[];
  cwd: string;
  format?: RdfFormat;
  graph?: string;
}): Source[] {
  const { patterns, cwd, format, graph } = options;
  return patterns
    .flatMap((pattern) => resolvePattern(pattern, cwd))
    .map((file) => ({
      format: format ?? readFormat(file),
      content: readText(file),
      label: file,
      graph,
    }));
}
