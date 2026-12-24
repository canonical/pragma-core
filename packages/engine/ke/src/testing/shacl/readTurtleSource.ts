import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { Source } from "../../lib/types.js";

/**
 * The Turtle source of a file, with its file URL as base so the relative
 * IRIs of the test suite (`<>`, `<x-data.ttl>`) resolve.
 *
 * @note Impure — reads the file.
 */
export default function readTurtleSource(path: string): Source {
  const base = pathToFileURL(path).href;
  return {
    content: `@base <${base}> .\n${readFileSync(path, "utf-8")}`,
    label: path,
  };
}
