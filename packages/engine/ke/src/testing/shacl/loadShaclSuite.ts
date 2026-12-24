import { relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SH } from "../../lib/shacl/constants.js";
import readList from "../../lib/shacl/readList.js";
import type { Term } from "../../lib/types.js";
import type { ShaclSuiteCase } from "../types.js";
import { MF, SHT } from "./constants.js";
import loadTurtleFile from "./loadTurtleFile.js";
import readTurtleIndex from "./readTurtleIndex.js";

/**
 * Load the validation cases of a W3C SHACL test suite by walking a manifest
 * and the manifests it includes. Case ids are the entry IRIs relative to
 * `root`, such as `core/node/and-001`. Every entry of the vendored suites
 * is a `sht:Validate` case with a data graph, a shapes graph and a result.
 *
 * @note Impure — reads the manifest files into Oxigraph stores that it
 * releases.
 */
export default async function loadShaclSuite(
  root: string,
  manifest: string,
): Promise<ShaclSuiteCase[]> {
  const cases: ShaclSuiteCase[] = [];
  const pending = [manifest];
  for (let path = pending.pop(); path; path = pending.pop()) {
    using store = await loadTurtleFile(path);
    const graph = await readTurtleIndex(store);
    const self: Term = {
      termType: "NamedNode",
      value: pathToFileURL(path).href,
    };
    for (const include of graph.findObjects(self, `${MF}include`)) {
      pending.push(fileURLToPath(include.value));
    }
    for (const list of graph.findObjects(self, `${MF}entries`)) {
      for (const entry of readList(graph, list) as Term[]) {
        const action = graph.findObjects(entry, `${MF}action`).at(0) as Term;
        const result = graph.findObjects(entry, `${MF}result`).at(0) as Term;
        const graphFile = (predicate: string) =>
          fileURLToPath(
            (graph.findObjects(action, predicate).at(0) as Term).value,
          );
        cases.push({
          id: relative(root, fileURLToPath(entry.value)),
          entry: entry.value,
          manifest: path,
          data: graphFile(`${SHT}dataGraph`),
          shapes: graphFile(`${SHT}shapesGraph`),
          failure: result.value === `${SHT}Failure`,
          disallows: graph
            .findObjects(result, `${SH}conformanceDisallows`)
            .map((severity) => severity.value),
        });
      }
    }
  }
  return cases.sort((a, b) => a.id.localeCompare(b.id));
}
