import compilePath from "../../lib/shacl/compilePath.js";
import { SH } from "../../lib/shacl/constants.js";
import formatTerm from "../../lib/shacl/formatTerm.js";
import readPath from "../../lib/shacl/readPath.js";
import type { GraphIndex } from "../../lib/shacl/types.js";
import type {
  ShaclProfileName,
  Term,
  ValidationReport,
} from "../../lib/types.js";
import type { ShaclCaseOutcome, ShaclSuiteCase } from "../types.js";
import { MATCH_FIELDS, MF } from "./constants.js";
import formatActualReport from "./formatActualReport.js";
import formatExpectedReport from "./formatExpectedReport.js";
import formatResultLine from "./formatResultLine.js";
import loadTurtleFile from "./loadTurtleFile.js";
import readTurtleIndex from "./readTurtleIndex.js";
import readTurtleSource from "./readTurtleSource.js";

/**
 * The messages of the expected results, by the line of their other
 * compared predicates, so an actual result keeps only the messages of the
 * expected results it matches.
 */
function readExpectedMessages(
  graph: GraphIndex,
  report: Term,
): Map<string, Set<string>> {
  const entries = graph.findObjects(report, `${SH}result`).flatMap((result) => {
    const key = formatResultLine(
      (field) =>
        graph
          .findObjects(result, field)
          .map((value) =>
            field === `${SH}resultPath`
              ? compilePath(readPath(graph, value))
              : formatTerm(value),
          ),
      MATCH_FIELDS,
    );
    return graph
      .findObjects(result, `${SH}resultMessage`)
      .map((message) => ({ key, message: formatTerm(message) }));
  });
  return new Map(
    entries.map(({ key }) => [
      key,
      new Set(
        entries
          .filter((other) => other.key === key)
          .map((other) => other.message),
      ),
    ]),
  );
}

/** Runs a case that expects a failure, and says whether it failed. */
async function compareFailure(
  run: () => Promise<ValidationReport>,
): Promise<ShaclCaseOutcome> {
  const outcome = await run().then(
    () => "report",
    () => "failure",
  );
  return { expected: ["failure"], actual: [outcome] };
}

/** Runs a case that expects a report, and gives both reports as lines. */
async function compareReport(
  graph: GraphIndex,
  testCase: ShaclSuiteCase,
  run: () => Promise<ValidationReport>,
): Promise<ShaclCaseOutcome> {
  const entry: Term = { termType: "NamedNode", value: testCase.entry };
  // The suite loader only keeps entries that have an mf:result.
  const report = graph.findObjects(entry, `${MF}result`).at(0) as Term;
  const messages = readExpectedMessages(graph, report);
  const actual = await run().then(
    (outcome) => formatActualReport(outcome, messages),
    (failure: unknown) => [`failure: ${String(failure)}`],
  );
  return { expected: formatExpectedReport(graph, report), actual };
}

/**
 * Run one suite case: validate its data graph against its shapes graph and
 * compare the report with the expected one, or expect a failure.
 *
 * The data graph is loaded into a store; the shapes are read from that
 * store when both graphs are the same file, and loaded apart otherwise. The
 * expected report is read from the same parse as the data when the data is
 * the manifest itself, so the blank nodes both reports name are the same.
 *
 * @note Impure — reads the case files, and creates Oxigraph stores that it
 * releases.
 */
export default async function runShaclCase(
  testCase: ShaclSuiteCase,
  profile: ShaclProfileName,
): Promise<ShaclCaseOutcome> {
  using data = await loadTurtleFile(testCase.data);
  // When the manifest is the data, the one store is released twice, and the
  // second time does nothing.
  using manifest =
    testCase.data === testCase.manifest
      ? data
      : await loadTurtleFile(testCase.manifest);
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
  // Awaited here: the stores are released when this block ends.
  return testCase.failure
    ? await compareFailure(run)
    : await compareReport(await readTurtleIndex(manifest), testCase, run);
}
