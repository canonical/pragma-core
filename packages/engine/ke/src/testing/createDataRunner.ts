import type { SelectRunner } from "../lib/shacl/types.js";
import type { TermBinding } from "../lib/types.js";

/** A runner that stands in for a data graph, with the queries it was given. */
interface DataRunner {
  /** Every query the runner was given, in order. */
  readonly queries: string[];
  /** The runner. */
  readonly run: SelectRunner;
}

/**
 * Create a runner that records each query and answers it with the rows given
 * for its position, or with no rows, to test code that queries a data graph.
 */
export default function createDataRunner(
  answers: TermBinding[][] = [],
): DataRunner {
  const queries: string[] = [];
  const run: SelectRunner = (query) => {
    queries.push(query);
    return answers.at(queries.length - 1) ?? [];
  };
  return { queries, run };
}
