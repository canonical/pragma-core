import { SH } from "../../src/lib/shacl/constants.js";
import formatTerm from "../../src/lib/shacl/formatTerm.js";
import type { ShaclProfileName, Term } from "../../src/lib/types.js";
import type { ShaclCaseOutcome, ShaclSuiteCase } from "../types.js";
import { MF } from "./constants.js";
import formatActualReport from "./formatActualReport.js";
import formatExpectedReport from "./formatExpectedReport.js";
import loadTurtleFile from "./loadTurtleFile.js";
import readTurtleIndex from "./readTurtleIndex.js";
import readTurtleSource from "./readTurtleSource.js";

/**
 * Run one suite case: validate its data graph against its shapes graph and
 * compare the report with the expected one, or expect a failure.
 *
 * The data graph is loaded into a store; the shapes are read from that
 * store when both graphs are the same file, and loaded apart otherwise. The
 * expected report is read from the same parse as the data when the data is
 * the manifest itself, so the blank nodes both reports name are the same.
 *
 * @note Impure — reads the case files and creates Oxigraph stores.
 */
export default async function runShaclCase(
  testCase: ShaclSuiteCase,
  profile: ShaclProfileName,
): Promise<ShaclCaseOutcome> {
  const data = await loadTurtleFile(testCase.data);
  const manifest =
    testCase.data === testCase.manifest
      ? data
      : await loadTurtleFile(testCase.manifest);
  try {
    const run = () =>
      data.validate({
        profile,
        ...(testCase.shapes === testCase.data
          ? {}
          : { shapes: [readTurtleSource(testCase.shapes)] }),
        ...(testCase.disallows.length > 0
          ? { conformanceDisallows: testCase.disallows }
          : {}),
      });
    if (testCase.failure) {
      const outcome = await run().then(
        () => "report",
        () => "failure",
      );
      return { expected: ["failure"], actual: [outcome] };
    }
    const graph = await readTurtleIndex(manifest);
    const entry: Term = { termType: "NamedNode", value: testCase.entry };
    // The suite loader only keeps entries that have an mf:result.
    const report = graph.findObjects(entry, `${MF}result`).at(0) as Term;
    const messages = new Set(
      graph
        .findObjects(report, `${SH}result`)
        .flatMap((result) => graph.findObjects(result, `${SH}resultMessage`))
        .map(formatTerm),
    );
    const actual = await run().then(
      (outcome) => formatActualReport(outcome, messages),
      (failure: unknown) => [`failure: ${String(failure)}`],
    );
    return { expected: formatExpectedReport(graph, report), actual };
  } finally {
    data.dispose();
    if (manifest !== data) manifest.dispose();
  }
}
